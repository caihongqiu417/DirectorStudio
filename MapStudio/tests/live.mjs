import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
import {start,reports,base} from './driver.mjs'

const file=await readFile(process.argv[2])
const ref=JSON.parse(await readFile(join(reports,'sequence.json'),'utf8'))
assert.equal(createHash('sha256').update(file).digest('hex'),ref.sha256)
const {browser,page,errors}=await start(512,288)
const save=(name,data)=>writeFile(join(reports,name),Buffer.from(data,'base64'))
const card=spawn('nvidia-smi',['--query-gpu=memory.used','--format=csv,noheader,nounits','-lms','250'],{windowsHide:true})
let mem=''
card.stdout.on('data',x=>mem+=x)
card.on('error',()=>{})
try{
  await page.goto(base+'/sequence.html')
  await page.waitForFunction(()=>!!window.sequence)
  assert.equal((await (await page.request.get(base+'/api/status')).json()).video,true)
  const world=await page.evaluate(b=>window.sequence.load(b),file.toString('base64'))
  assert.equal(world.id,ref.world)
  const stats={}
  for(const [pass,steps] of [['block',2],['surface',2],['surface',3]]){
    const dir=pass+steps
    await mkdir(join(reports,dir),{recursive:true})
    // One request at a time. Timing ends after bitmap decoding and drawing.
    // Only copy bytes back to Node after finishing each uninterrupted run.
    const measured=await page.evaluate(async({track,pass,steps})=>{
      const {viewport:v,liveFrame}=window.sequence
      const scaled=document.createElement('canvas')
      const target=document.createElement('canvas')
      target.width=512;target.height=288
      target.style.cssText='position:absolute;inset:0;pointer-events:none'
      document.body.appendChild(target)
      const ctx=target.getContext('2d')
      const results=[],signal=new AbortController().signal
      for(const [i,t] of track.entries()){
        const start=performance.now()
        v.renderAt(t.view,t.time,pass)
        const frame=await liveFrame(v.canvas,scaled,steps,signal)
        if(!frame)throw Error('模型正忙，请关闭其他试画并重试。')
        ctx.drawImage(frame.bitmap,0,0)
        frame.bitmap.close()
        results.push({start,end:performance.now(),image:frame.jpeg,input:frame.input,ms:frame.info.inferMs,
          wall:frame.info.processMs,stats:i===0||i===track.length-1?frame.info:undefined})
      }
      target.remove()
      return results
    },{track:ref.track,pass,steps})
    const timings=measured.map(({image,input,start,end,...other})=>({start,end,...other,totalMs:end-start}))
    const warm=timings.slice(1)
    const summaries={}
    for(const key of ['totalMs','ms','wall']){
      const v=warm.map(f=>f[key]).sort((a,b)=>a-b)
      summaries[key]={p50:v[Math.floor(.5*v.length)],p95:v[Math.floor(.95*v.length)]}
    }
    const fps=1000*warm.length/(warm.at(-1).end-warm[0].start)
    console.log(dir,timings[0],fps,summaries)
    stats[dir]={fps,summaries,timings}
    for(const [i,f] of measured.entries()){
      const id=String(i).padStart(4,'0')
      await save(dir+'/'+id+'.jpg',f.image)
      await save(dir+'/'+id+'-input.jpg',f.input)
    }
    const samples=mem.trim().split(/\s+/).map(Number)
    await writeFile(join(reports,'monitor.json'),JSON.stringify({sha256:ref.sha256,peakCardMiB:Math.max(...samples),stats},null,2))
  }
  assert.deepEqual(errors,[])
}finally{card.kill();await browser.close()}
