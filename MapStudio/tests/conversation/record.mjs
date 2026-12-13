/** Run from MapStudio. --serve starts only this standalone editor fixture.
 * The normal run records in a fresh browser profile and verifies the archive. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,resolve,extname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {build} from 'esbuild'
import {unzipSync,strFromU8} from 'fflate'

const root=join(homedir(),'Documents','ZaojingReview','Conversation-20261212-A','ui')
await mkdir(root,{recursive:true})
if(process.argv[2]==='--encode'){
  const take=process.argv[3]
  if(!/^take-[a-zA-Z0-9]+$/.test(take))throw Error('请提供本次录制的目录名。')
  const dir=join(root,take)
  const {recording}=JSON.parse(await readFile(join(dir,'run.json'),'utf8'))
  await encode(dir,recording.frames,recording.frames[0].time+recording.seconds,'review-final.mp4')
  process.exit(0)
}
const path=await mkdtemp(join(root,'take-'))
console.log(path)
const temp=join(path,'temp')
await mkdir(temp)
process.env.TMP=process.env.TEMP=process.env.TMPDIR=temp
const web=join(path,'web')
await build({entryPoints:['tests/conversation/demo.tsx'],outdir:web,bundle:true,format:'esm',target:'es2022',
  minify:true,define:{'process.env.NODE_ENV':'"production"'}})
await writeFile(join(web,'index.html'),'<!doctype html><html lang="zh-CN"><meta charset="utf-8">'+
  '<title>造境 · 预览和追改</title><link rel="stylesheet" href="./demo.css"><link rel="icon" href="data:,">'+
  '<div id="root"></div><script type="module" src="./demo.js"></script></html>')

const base='http://127.0.0.1:47960'
const existing=await fetch(base+'/api/status',{signal:AbortSignal.timeout(1800),redirect:'error'})
  .then(r=>r.ok).catch(()=>false)
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.jpg':'image/jpeg',
  '.glb':'model/gltf-binary','.hdr':'application/octet-stream'}
const server=createServer(async(req,res)=>{
  try{
    const host='127.0.0.1:'+server.address().port
    if(req.headers.host!==host||req.method!=='GET')throw Error()
    const {pathname:p}=new URL(req.url,'http://'+host)
    if(p==='/api/status')return res.end(JSON.stringify({ready:false,local:true,provider:'offline'}))
    const name=p==='/'?'index.html':p.slice(1)
    let bytes
    if(['index.html','demo.js','demo.css'].includes(name))bytes=await readFile(join(web,name))
    else if(/^data\/(skies|models|textures)\/[\w-]+\.(hdr|glb|jpg)$/.test(name)){
      if(existing){
        const data=await fetch(base+p,{redirect:'error'})
        if(data.ok)bytes=Buffer.from(await data.arrayBuffer())
      }
      bytes??=await readFile(resolve(name))
    }else throw Error()
    res.writeHead(200,{'Content-Type':mime[extname(name)]})
    res.end(bytes)
  }catch{res.writeHead(404);res.end()}
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const url='http://127.0.0.1:'+server.address().port+'/'
console.log(url)
if(!process.argv.includes('--serve')){
  try {await record()}
  finally {server.close();server.closeAllConnections()}
}

/** Chrome can deliver compressed frames out of order. Sort by capture time,
 * keeping the original arrival order in run.json. Millisecond input timebase
 * avoids rounding every frame interval independently to a 25 fps timeslot. */
async function encode(dir,frames,end,output){
  const timed=[...frames].sort((a,b)=>a.time-b.time)
  const manifest=timed.map(({file,time},i)=>{
    if(!/^f[0-9]+\.jpg$/.test(file))throw Error('帧名无效。')
    const seconds=Math.max(0,(timed[i+1]?.time??end)-time)
    return "file '"+file+"'\noption framerate 1000\nduration "+seconds.toFixed(6)
  }).join('\n')
  const cwd=join(dir,'temp')
  await writeFile(join(cwd,'timed.txt'),manifest+"\nfile '"+timed.at(-1).file+"'\noption framerate 1000\n")
  // Concat's repeated final file sets the end timestamp. Its own estimated
  // duration must not add another hold after the user stopped recording.
  const count=Math.round((end-timed[0].time)*25)
  execFileSync('ffmpeg',['-nostdin','-n','-loglevel','error','-f','concat','-safe','0','-i','timed.txt',
    '-vf','fps=25,format=yuv420p','-frames:v',String(count),'-c:v','libx264','-threads','2','-preset','fast','-crf','18',
    '-movflags','+faststart',join(dir,output)],{cwd,windowsHide:true})
}

/** Chrome emits a frame only when the page changes. Keep the real wait
 * for each preview visible by encoding the time until the next change. */
async function capture(page){
  const cdp=await page.context().newCDPSession(page)
  const frames=[],pending=[]
  cdp.on('Page.screencastFrame',({data,metadata,sessionId})=>{
    const file='f'+frames.length+'.jpg'
    frames.push({file,time:metadata.timestamp})
    pending.push(writeFile(join(temp,file),Buffer.from(data,'base64')))
    void cdp.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
  })
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:91})
  return async()=>{
    const end=Date.now()/1000
    await cdp.send('Page.stopScreencast')
    await Promise.all(pending)
    assert(frames.length>1)
    await encode(path,frames,end,'review.mp4')
    return {seconds:end-frames[0].time,encodedFps:25,frames}
  }
}

async function record(){
  const {chromium}=await import('playwright-core')
  const executablePath=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(file=>file&&existsSync(file))
  const browser=await chromium.launch({headless:true,executablePath,downloadsPath:temp,
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-compositing','--no-first-run']})
  const page=await browser.newPage({viewport:{width:1440,height:864},acceptDownloads:true})
  page.setDefaultTimeout(30000)
  const log={browser:browser.version(),renderer:'',model:null,staticService:existing,actions:[],errors:[]}
  page.on('pageerror',e=>log.errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')log.errors.push(m.text())})
  page.on('request',r=>{if(r.url().includes('/api/chat'))log.errors.push('unexpected model call')})
  const ready=()=>page.locator('[data-ready=true]').waitFor({timeout:90000})
  const btn=name=>page.getByRole('button',{name,exact:true})
  async function note(action){
    await ready()
    const entry={action,seconds:Date.now()/1000,state:await page.locator('.turn-demo').evaluate(x=>({...x.dataset})),
      panel:await page.locator('aside').innerText()}
    log.actions.push(entry)
    console.log(action,entry.state.count,entry.state.version)
    assert.equal(await page.getByRole('alert').count(),0,entry.panel)
    return entry.state
  }
  async function click(name){
    await btn(name).click()
    return note(name)
  }
  async function shot(name){
    await page.waitForTimeout(550)
    await page.screenshot({path:join(path,name+'.png')})
  }
  async function request(text){
    const input=page.getByRole('textbox',{name:'场景指令'})
    await input.fill(text)
    await page.waitForTimeout(600)
    const previous=await page.locator('.turn-demo').getAttribute('data-preview')
    const state=await click(previous?'追改':'预览')
    assert(state.preview&&previous!==state.preview,text+' 没有生成新的预览')
  }
  async function save(name){
    const download=page.waitForEvent('download')
    await click('保存工程')
    const file=join(path,name+'.zaojing')
    await (await download).saveAs(file)
    const data=unzipSync(await readFile(file))
    return {file,world:JSON.parse(strFromU8(data['world.json']))}
  }
  try{
    await page.goto(url+'?record')
    await ready()
    log.renderer=await page.locator('canvas').evaluate(el=>{
      const gl=el.getContext('webgl2')
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    })
    assert.match(log.renderer,/SwiftShader/)
    assert.equal((await note('空工程')).count,'0')
    const stop=await capture(page)
    await shot('01-empty')
    await click('俯视')
    await request('来条小路')
    await shot('02-left')
    const choices=page.locator('.zj-options button')
    assert.equal(await choices.count(),2)
    const initial=await page.locator('.turn-demo').getAttribute('data-preview')
    await choices.nth(1).click()
    const selected=await note('第二种')
    assert.equal(selected.count,'0')
    assert(selected.preview&&selected.preview!==initial)
    assert.equal(await choices.nth(1).getAttribute('aria-pressed'),'true')
    await shot('03-right')
    assert.equal((await click('看原版')).original,'true')
    assert(await btn('确认写入').isDisabled())
    await shot('04-original')
    await click('回到预览')
    assert.equal(await page.locator('.turn-demo').getAttribute('data-preview'),selected.preview)
    await request('还是第一种，再绕一下')
    await shot('05-revised')
    assert.equal((await click('确认写入')).count,'1')
    const first=await save('road')
    assert.equal(first.world.nodes[0].body.points.length,4)
    assert(first.world.nodes[0].body.points[2][0]<0||first.world.nodes[0].body.points[1][0]<0)
    await page.getByLabel('工程文件').setInputFiles(first.file)
    await btn('确认打开').waitFor()
    await click('确认打开')
    assert.deepEqual((await save('reopened')).world,first.world)
    await shot('06-reopened')
    await request('这里有些空')
    await shot('07-planting')
    await click('确认写入')
    const started=await save('garden')
    assert(started.world.nodes.length>1)
    assert.deepEqual(first.world.nodes[0],started.world.nodes[0])
    await request('有些阴森但别暗')
    await shot('08-weather')
    await click('放弃')
    assert.deepEqual((await save('discarded')).world,started.world)
    await request('有些阴森但别暗')
    await click('确认写入')
    await shot('09-confirmed')
    await click('转到背面')
    await shot('10-reverse')
    await click('转到背面')
    const prop=started.world.nodes.find(n=>n.body.kind==='prop')
    assert(prop)
    await page.getByRole('textbox',{name:'场景指令'}).fill('向右挪半米')
    assert.equal((await click('预览')).preview,'')
    await page.getByRole('status').waitFor()
    await shot('11-question')
    await page.locator('[data-node="'+prop.id+'"]').click()
    await click('靠近所选')
    await shot('11-selected')
    assert((await click('用所选物件预览')).preview)
    await shot('12-local')
    await click('放弃')
    await click('清空选择')
    await shot('13-close')
    const last=await save('editable')
    assert.deepEqual(last.world.nodes,started.world.nodes)
    assert.notDeepEqual(last.world.sky,started.world.sky)
    log.recording=await stop()
    assert.deepEqual(log.errors,[])
    console.log('ok',log.recording.seconds,'s')
  }catch(error){
    log.errors.push(String(error))
    console.error(await page.locator('body').innerText())
    await shot('failed')
    throw error
  }finally{
    await writeFile(join(path,'run.json'),JSON.stringify(log,null,2))
    await browser.close()
  }
}
