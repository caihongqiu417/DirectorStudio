import {chromium} from 'playwright-core'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import {createRuntime} from '../dist/sdk-package/sdk/runtime.js'

const dir=resolve(process.env.STUDY||join(homedir(),'Documents','SkillStudioDev','performance-'+Date.now()))
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--enable-webgl','--ignore-gpu-blocklist','--disable-background-timer-throttling']})
const runtime=await createRuntime(await readFile('public/runtime.wasm'))
const p=JSON.parse(await readFile('examples/01-flight.skillproject','utf8'))
const runs=[]
const report={date:new Date().toISOString(),browser:browser.version(),mode:'headless-chrome real time, 1440x936, viewport 1440x810, 30 fps, after warm-up',runs}
const page=await browser.newPage({viewport:{width:1440,height:936}})
page.setDefaultTimeout(90000)
page.on('dialog',d=>d.accept())
const errors=[]
page.on('pageerror',e=>errors.push(String(e)))
await page.route('**/api/status',r=>r.fulfill({json:{app:'skillstudio'}}))
try{
  await page.goto('http://127.0.0.1:'+(process.env.SKILL_PORT||48937)+'/?review')
  await page.waitForFunction(()=>window.review?.state().ready)
  report.gpu=await page.evaluate(()=>{
    const gl=document.querySelector('canvas').getContext('webgl2')
    const info=gl.getExtension('WEBGL_debug_renderer_info')
    return gl.getParameter(info?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)
  })
  console.log(report.gpu)
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  for(const [actors,count,high] of [[3,3,true],[10,9,true],[18,17,true],[18,17,false]]){
    while(p.actors.length<actors){
      const i=p.actors.length
      p.actors.push({...p.actors[i%3],team:1,id:i+1,pos:{x:1.1+(i%4)*.94,z:Math.floor(i/4)*1.3-2.85,y:0}})
    }
    const s=p.skills[0];s.count=count;s.interval=.05
    const filename=join(dir,actors+'-'+count+'.skillproject')
    await writeFile(filename,JSON.stringify(p))
    await page.locator('header input[type=file]').setInputFiles(filename)
    await page.waitForFunction(n=>window.review.state().data.project.actors.length===n&&window.review.state().ready,actors)
    if(!high){await click('工作区布局');await page.getByLabel('高品质泛光').uncheck();await click('关闭设置')}
    await page.evaluate(()=>{for(let n=0;n<90;n+=15)window.review.sample(n)})
    await click('试放')
    const m=await page.evaluate(()=>new Promise(resolve=>{
      const seen=new Set(),times=[]
      let begin,prev
      function step(now){
        const t=window.review.state().data.time
        if(begin===undefined&&t>=.2)begin=now
        if(begin!==undefined&&t<=3.2){
          const n=Math.round(t*30)
          if(!seen.has(n)){seen.add(n);if(prev!==undefined)times.push(now-prev);prev=now}
        }
        if(t>=3.2){
          times.sort((a,b)=>a-b)
          const elapsed=(now-begin)/1000
          resolve({seconds:elapsed,distinctFrames:seen.size,displayFps:+((seen.size-1)/elapsed).toFixed(2),
            p95Ms:+(times[Math.floor(times.length*.95)]??0).toFixed(1)})
        }else requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    }))
    const samples=[]
    const origin={...p.actors[0].pos,y:1}
    for(let i=0;i<150;i++){
      const start=performance.now()
      runtime.sample(s,p.actors,(i%100)/30,origin,p.aim)
      if(i>=20)samples.push(performance.now()-start)
    }
    samples.sort((a,b)=>a-b)
    runs.push({actors,count,high,...m,wasmMedianMs:+samples[65].toFixed(3),wasmP95Ms:+samples[123].toFixed(3)})
    console.log(runs.at(-1))
    await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2))
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
