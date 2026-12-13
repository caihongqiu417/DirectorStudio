import {readFile,writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {start,base,reports} from './driver.mjs'
import assert from 'node:assert/strict'
const read=name=>readFile(join(reports,name))
const [source,weights,sequence]=await Promise.all([readFile(process.argv[2]),read('weights.json'),read('sequence.json')])
const {track,sha256}=JSON.parse(sequence)
const hash=buf=>createHash('sha256').update(buf).digest('hex')
assert.equal(hash(source),sha256)
const {browser,page,errors}=await start(480,270)
const smi=spawn('nvidia-smi',['--query-gpu=memory.used','--format=csv,noheader,nounits','-lms','200'],{windowsHide:true})
let samples=''
smi.stdout.on('data',chunk=>{samples+=chunk})
smi.on('error',e=>console.log(e.message))
try{
  await page.goto(base+'/sequence.html')
  await page.waitForFunction(()=>!!window.sequence)
  await page.evaluate(data=>window.sequence.load(data),source.toString('base64'))
  const reuse=!process.argv.includes('--rebuild')
  const {pngs,timings,...result}=await page.evaluate(({weights,track,reuse})=>window.sequence.realtime(weights,track,reuse),{weights:JSON.parse(weights),track,reuse})
  result.reuse=reuse
  for(const [name,data] of Object.entries(pngs))await writeFile(join(reports,'rt-'+name+'.png'),Buffer.from(data,'base64'))
  const i=String(Math.floor(track.length/3)).padStart(4,'0')
  const compare=async(a,b)=>page.evaluate(async({a,b})=>{
    const pixels=async src=>{
      const img=new Image();img.src='data:image/png;base64,'+src;await img.decode()
      const c=document.createElement('canvas');c.width=img.width;c.height=img.height
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0)
      return ctx.getImageData(0,0,c.width,c.height).data
    }
    const [x,y]=await Promise.all([pixels(a),pixels(b)])
    let peak=0,total=0,changedPixels=0
    for(let i=0;i<x.length;i+=4){
      let change=false
      for(let k=0;k<3;k++){
        const d=Math.abs(x[i+k]-y[i+k])
        peak=Math.max(peak,d);total+=d;change||=d>0
      }
      if(change)changedPixels++
    }
    return {mae:total/(x.length*.75),peak,changedPixels}
  },{a,b})
  result.validation={
    i,block:await compare(pngs.input,(await read('frames/'+i+'/block.png')).toString('base64')),
    vsPython:await compare(pngs.gpu,(await read('predictions/'+i+'.png')).toString('base64')),
    vsEdit:await compare(pngs.gpu,pngs.after),vsUndo:await compare(pngs.gpu,pngs.restored)
  }
  result.latency={}
  for(const key of ['sourceMs','inferMs','totalMs']){
    const ordered=timings.map(t=>t[key]).sort((a,b)=>a-b)
    result.latency[key]={p50:ordered[Math.floor(ordered.length*.5)],p95:ordered[Math.floor(ordered.length*.95)]}
  }
  const mem=samples.trim().split(/\s+/).filter(Boolean).map(Number)
  result.wholeDeviceMiB={before:mem[0],peak:mem.length?Math.max(...mem):null,samples:mem.length}
  console.log(result)
  await writeFile(join(reports,reuse?'realtime.json':'rebuild.json'),JSON.stringify({...result,timings,sha256,weights:hash(weights)},null,2))
  assert.deepEqual(errors,[])
  assert.ok(result.validation.vsPython.mae<.1)
  assert.ok(result.edit.changed&&result.edit.restored&&result.edit.stableIDs&&result.edit.stableDepth)
}finally{smi.kill();await browser.close()}
