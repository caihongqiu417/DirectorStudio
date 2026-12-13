/** Route replay at 512 by 288. Benchmark has no sleep and no parallel
 * requests. Movie playback is paced from the recorded path, independently
 * of the measured model throughput. Never send a private project off-host. */
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {start,reports,base} from './driver.mjs'

assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)
const file=await readFile(process.argv[2])
const {world,track,sha256,fps}=JSON.parse(await readFile(process.argv[3],'utf8'))
assert.equal(createHash('sha256').update(file).digest('hex'),sha256)
const status=await (await fetch(base+'/api/status')).json()
assert.ok(status.temporal,'需要时序试色服务')
const {browser,page,errors}=await start(512,288)
const summary={world,sha256,fps,frames:track.length,passes:{}}
const save=async()=>writeFile(join(reports,'latency.json'),JSON.stringify(summary,null,2))
const folder=async key=>mkdir(join(reports,key))
const keep=(key,i,data)=>writeFile(join(reports,key,String(i).padStart(4,'0')+'.jpg'),Buffer.from(data,'base64'))
try{
  await page.goto(base+'/sequence.html')
  await page.waitForFunction(()=>!!window.sequence)
  const scene=await page.evaluate(b=>window.sequence.load(b),file.toString('base64'))
  assert.equal(scene.id,world)
  summary.renderer=await page.evaluate(()=>{
    const gl=window.sequence.viewport.canvas.getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info')
    return gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)
  })
  for(const pass of ['block','surface']){
    await folder(pass);await folder(pass+'-in');await folder(pass+'-back')
    const rows=await page.evaluate(async({track,pass})=>{
      const {viewport:v,liveFrame}=window.sequence
      const scaled=document.createElement('canvas'),out=document.createElement('canvas')
      out.width=512;out.height=288
      out.style.cssText='position:absolute;inset:0;pointer-events:none'
      document.body.appendChild(out)
      const c=out.getContext('2d'),stream=crypto.randomUUID(),signal=new AbortController().signal
      const rows=[]
      for(const [index,t] of [...track,...track.toReversed()].entries()){
        const start=performance.now()
        v.renderAt(t.view,t.time,pass)
        const frame=await liveFrame(v.canvas,scaled,3,signal,{pass,revision:0,stream,index})
        if(!frame)throw Error('模型正在处理其他试画。')
        c.drawImage(frame.bitmap,0,0)
        frame.bitmap.close()
        const end=performance.now()
        if(frame.info.reset!==(index===0))throw Error('试画流发生意外重置。')
        rows.push({start,end,ms:end-start,inferMs:frame.info.inferMs,info:index===0?frame.info:undefined,
          image:frame.jpeg,input:frame.input})
      }
      out.remove()
      return rows
    },{track,pass})
    const ms=rows.slice(1).map(r=>r.ms).sort((a,b)=>a-b)
    const report={model:rows[0].info.model,device:rows[0].info.device,
      firstMs:rows[0].ms,steadyFPS:1000*ms.length/(rows.at(-1).end-rows[0].end),
      p50ms:ms[Math.ceil(.5*ms.length)-1],p95ms:ms[Math.ceil(.95*ms.length)-1],
      identicalInputs:0}
    for(const [i,r] of rows.slice(0,track.length).entries()){
      const back=rows.at(-1-i)
      if(r.input===back.input)report.identicalInputs++
      await Promise.all([keep(pass+'-in',i,r.input),keep(pass,i,r.image),keep(pass+'-back',i,back.image)])
    }
    console.log(pass,report)
    summary.passes[pass]={...report,timings:rows.map(({image,input,...timing})=>timing)}
    await save()
    assert.equal(report.identicalInputs,track.length)
  }
  await folder('beauty')
  for(const [i,t] of track.entries()){
    const ref=await page.evaluate(({view,time})=>{
      const v=window.sequence.viewport
      v.renderAt(view,time,'beauty')
      return v.canvas.toDataURL('image/jpeg',.94).split(',')[1]
    },t)
    await keep('beauty',i,ref)
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
// Left to right in each row: input, local prediction, ordinary 3D rendering.
// The rightmost reference is deliberately repeated to compare either row.
const inputs=['block-in','block','surface-in','surface','beauty']
const ff=inputs.flatMap(key=>['-framerate',String(fps),'-i',key+'/%04d.jpg'])
execFileSync('ffmpeg',['-v','error',...ff,'-filter_complex',
  '[4:v]split=2[b][s];[0:v][1:v][b]hstack=3[top];[2:v][3:v][s]hstack=3[bottom];[top][bottom]vstack=2,format=yuv420p',
  '-threads','4','-c:v','libx264','-preset','veryfast','-crf','15','-movflags','+faststart','compare.mp4'],{cwd:reports,windowsHide:true})
