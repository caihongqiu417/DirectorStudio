/** Exercise drawer switches in a fresh profile. Neither the app bundle
 * on disk nor the active editor is replaced. Only the buttons drive edits.
 * Optional RDC mode connects solely to an isolated test Chrome profile. */
import {readFile,writeFile} from 'node:fs/promises'
import {join,basename} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {start,base,reports} from './driver.mjs'
import {record} from './record.mjs'
import assert from 'node:assert/strict'

const [file,mode='check']=process.argv.slice(2)
assert.ok(file&&['baseline','check','rdc'].includes(mode))
assert.equal(new URL(base).hostname,'127.0.0.1')
const result={file,mode,steps:[],errors:[]}
const compiled=await build({entryPoints:{index:'app/index.tsx','traversal-worker':'app/traversal-worker.ts'},
  outdir:'unused',bundle:true,write:false,format:'esm',target:'es2022',define:{'process.env.NODE_ENV':'"production"'}})
const bundle=new Map(compiled.outputFiles.map(f=>[basename(f.path),Buffer.from(f.contents)]))
result.bundleHash=createHash('sha256').update(bundle.get('index.js')).digest('hex')
async function connect(){
  if(mode!=='rdc')return start(1280,800)
  // This directory must be unique and supplied as Chrome's --user-data-dir.
  const portFile=join(reports,'chrome','DevToolsActivePort')
  for(let i=0;i<900;i++){
    const address=await readFile(portFile,'utf8').catch(()=>'')
    if(address){
      const [port,path]=address.trim().split(/\r?\n/)
      assert.match(port,/^\d+$/)
      assert.match(path,/^\/devtools\/browser\/[0-9a-f-]+$/)
      const browser=await chromium.connectOverCDP('ws://127.0.0.1:'+port+path)
      const page=browser.contexts()[0].pages().find(p=>p.url().startsWith(base+'/'))||await browser.contexts()[0].newPage()
      return {browser,page,errors:[]}
    }
    await new Promise(r=>setTimeout(r,100))
  }
  throw Error('No isolated RenderDoc profile started')
}
const {browser,page,errors}=await connect()
const button=name=>page.getByRole('button',{name,exact:true}).first()
const click=async name=>{await button(name).click({timeout:10000});result.steps.push({name,time:Date.now()})}
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:90000})
let stop
try{
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==new URL(base).origin||url.pathname==='/api/chat')return route.abort()
    if(url.pathname==='/')return route.fulfill({path:'app/index.html',contentType:'text/html'})
    const asset=bundle.get(url.pathname.slice(1))
    if(asset)return route.fulfill({body:asset,contentType:url.pathname.endsWith('.js')?'text/javascript':'text/css'})
    return route.continue()
  })
  await page.goto(base);await ready()
  await page.locator('[aria-label="打开工程"][type=file]').setInputFiles(file)
  await page.locator('[data-review]').waitFor({timeout:90000})
  await ready();await click('确认写入');await page.locator('[data-review]').waitFor({state:'detached'})
  await ready();await click('自由看');await click('看全貌')
  await click('环境设置');await click('视角')
  await page.locator('button.listItem').first().click()
  await click('收起右栏');await page.waitForTimeout(380)
  const main=page.locator('main>canvas')
  if(mode!=='rdc')await main.evaluate(canvas=>{
    // Instrument only this canvas. Keep one native callback per existing
    // registration. Read the preserved color buffer just before compositing.
    const gl=canvas.getContext('webgl2')
    const stats={events:[],clears:0,clearsInResize:0,clearsOutOfAnimation:0,rafCount:0,rafPerTick:{},bufferChanges:[],frames:[]}
    const sample=()=>{
      const pixel=new Uint8Array(4*8*8)
      if(gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)!==null)throw Error('Unexpected source framebuffer')
      gl.readPixels(canvas.width>>1,canvas.height>>1,8,8,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      return {at:performance.now(),css:[canvas.clientWidth,canvas.clientHeight],size:[canvas.width,canvas.height],
        rgb:Math.max(...pixel.filter((_,i)=>i%4!==3)),alpha:pixel[3],clears:stats.clears}
    }
    const observer=new ResizeObserver(()=>stats.events.push(sample()))
    const raf=window.requestAnimationFrame.bind(window)
    const clear=gl.clear.bind(gl)
    let inAnimation=false
    window.requestAnimationFrame=cb=>raf(time=>{
      inAnimation=true
      const count=stats.clears
      try{return cb(time)}
      finally{
        inAnimation=false
        if(stats.clears>count){
          stats.rafCount++
          stats.rafPerTick[time]=(stats.rafPerTick[time]||0)+1
          stats.frames.push({time,clears:stats.clears-count,width:canvas.width,height:canvas.height})
        }
      }
    })
    gl.clear=function(mask){
      stats.clears++
      if(!inAnimation)stats.clearsOutOfAnimation++
      return clear(mask)
    }
    for(const key of ['width','height']){
      const d=Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,key)
      Object.defineProperty(canvas,key,{...d,set(value){
        stats.bufferChanges.push({time:performance.now(),key,old:d.get.call(this),value,inAnimation})
        return d.set.call(this,value)
      }})
    }
    observer.observe(canvas)
    window.readResizeEvidence=()=>({...stats,final:sample()})
  })
  if(mode!=='rdc')stop=await record(page,reports,'drawers')
  const iterations=mode==='rdc'?30:4
  for(let i=0;i<iterations;i++){
    for(const label of ['我的物件','环境设置','收起右栏','试走','我的物件','收起左栏']){
      await click(label);await page.waitForTimeout(95)
    }
    await page.keyboard.press('Tab');await page.waitForTimeout(130)
    await page.keyboard.press('Tab');await page.waitForTimeout(130)
  }
  await page.waitForTimeout(250)
  if(mode!=='rdc'){
    const data=await page.evaluate(()=>window.readResizeEvidence())
    result.stats=data
    const end=stop;stop=undefined;await end()
    const raw=execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-i',join(reports,'drawers.mp4'),'-vf',
      'crop=360:280:460:240,scale=24:16,format=gray','-f','rawvideo','-'])
    const flat=[]
    for(let i=0;i<raw.length;i+=384){
      const tile=raw.subarray(i,i+384)
      if(Math.max(...tile)-Math.min(...tile)<=2&&Math.max(...tile)<36)flat.push(i/384)
    }
    const count=data.events.length-1
    const summary={events:count,resets:data.bufferChanges.length,emptyBuffers:data.events.filter(e=>e.rgb===0).length,
      frames:raw.length/384,blankFrames:flat,clearsOutsideFrame:data.clearsOutOfAnimation,
      clearsPerRenderedFrame:[...new Set(data.frames.map(f=>f.clears))],maxGLCallbacks:Math.max(...Object.values(data.rafPerTick))}
    result.summary=summary
    console.log('RESIZE',summary)
    assert.equal(count,8*iterations)
    assert.ok(data.final.rgb>0)
    assert.deepEqual(data.final.size,data.final.css)
    assert.ok(data.frames.length>8*iterations)
    if(mode==='baseline'){
      assert.ok(summary.emptyBuffers&&flat.length)
    }else{
      assert.equal(summary.emptyBuffers,0)
      assert.deepEqual(flat,[])
      assert.equal(summary.maxGLCallbacks,1)
      assert.equal(summary.clearsPerRenderedFrame.length,1)
      assert.ok(data.bufferChanges.every(r=>r.inAnimation))
    }
  }
  assert.deepEqual(errors,[])
}catch(e){result.failure=String(e);throw e}
finally{
  result.errors=errors
  await writeFile(join(reports,'resize.json'),JSON.stringify(result,null,2))
  try{if(stop)await stop()}finally{
    if(mode==='rdc')await browser.newBrowserCDPSession().then(c=>c.send('Browser.close')).catch(()=>{})
    await browser.close()
  }
}
