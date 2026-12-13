/** Debug-only single-sample replay of one measured pixel. Only attach to
 * the temporary profile created by the paired RenderDoc launch. */
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {base,reports} from './driver.mjs'
import assert from 'node:assert/strict'
const profile=join(reports,'chrome','DevToolsActivePort')
let address=''
for(let i=0;!address&&i<900;i++){
  address=await readFile(profile,'utf8').catch(()=>'')
  if(!address)await new Promise(r=>setTimeout(r,100))
}
const [port,path]=address.trim().split(/\r?\n/)
assert.match(port,/^\d+$/)
assert.match(path,/^\/devtools\/browser\/[0-9a-f-]+$/)
const browser=await chromium.connectOverCDP('ws://127.0.0.1:'+port+path)
try{
  const context=browser.contexts()[0],page=context.pages()[0]??await context.newPage()
  await page.setViewportSize({width:1920,height:1080})
  await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(kind,options){
      return get.call(this,kind,kind==='webgl2'?{...options,antialias:false}:options)
    }
  })
  await page.goto(base+'/sequence.html')
  await page.waitForFunction(()=>!!window.sequence)
  const data=(await readFile(process.argv[2]??join(reports,'../flora-spring1/reopened.zaojing'))).toString('base64')
  const out=await page.evaluate(async ({data,focus})=>{
    const {cameras}=await window.sequence.load(data)
    const v=window.sequence.viewport,cam={...cameras.at(-2).view,aspect:16/9}
    if(focus){
      const n=v.active.site.objects.find(n=>n.name===focus)
      v.frame(n.id)
      Object.assign(cam,v.view(),{aspect:16/9})
    }
    const render=()=>{v.renderAt(cam,1.25,'beauty');return v.measure()}
    const f=render(),x=focus?Math.floor(f.width/2):65,y=focus?Math.floor(f.height/2):780,i=(y*f.width+x)*4
    const observed=v.pick([(x+.5)/f.width,(y+.5)/f.height])
    let iFrame=0
    function loop(){if(iFrame++<240){render();requestAnimationFrame(loop)}}
    requestAnimationFrame(loop)
    window.done=()=>iFrame>=238
    return {cam,x,y,width:f.width,height:f.height,observed,id:Array.from(f.id.slice(i,i+4)),depth:Array.from(f.depth.slice(i,i+4)),name:f.keys[f.id[i]+256*f.id[i+1]+65536*f.id[i+2]]}
  },{data,focus:process.argv[3]})
  await writeFile(join(reports,'probe.json'),JSON.stringify(out))
  console.log(out)
  await page.waitForFunction(()=>window.done(),null,{timeout:155000})
}finally{
  await browser.newBrowserCDPSession().then(c=>c.send('Browser.close')).catch(()=>{})
  await browser.close().catch(()=>{})
}
