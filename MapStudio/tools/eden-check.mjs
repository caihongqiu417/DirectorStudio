/** Verify an export locally, without loading any model weights or Python code.
 * Usage: node tools/eden-check.mjs export-directory [tour.json project.zaojing] */
import { readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { unzipSync } from 'fflate'
import { recording, fps, width, height } from './eden.mjs'

const [dir,track,project]=process.argv.slice(2)
if(!dir||!!track!==!!project)throw Error('Expected an export directory, optionally followed by tour.json and project.zaojing')
const root=resolve(dir)
const hash=b=>createHash('sha256').update(b).digest('hex')
const parse=b=>JSON.parse(b.toString('utf8').replace(/^\uFEFF/,''))
const get=k=>readFile(join(root,k))
const meta=parse(await get('capture.json'))
const recipe=parse(await get('recipe.json'))
const cameras=parse(await get('cameras.json'))
const bundle=await get('eden-input.zip'),files=unzipSync(bundle)
assert.equal(hash(bundle),meta.zipSHA256)
const {id}=meta
assert.ok(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id))
const sub=id+'/'
const paths=['manifest.csv',...['recording.mp4','cover.png','first-frame.png','prompts.json','prompts.txt'].map(k=>sub+k)]
assert.deepEqual(Object.keys(files).sort(),paths.sort())
for(const k of paths){
  assert.equal(hash(files[k]),meta.files[k])
  assert.equal(hash(await get(k)),meta.files[k])
}
const manifest=Buffer.from(files['manifest.csv']).toString('utf8')
const row=/^id,prompt,proxy_video,first_frame\n([^,]+),"((?:[^"]|"")*)",([^,]+),([^,]+)\n$/.exec(manifest)
assert.ok(row,'Malformed manifest')
const prompts=parse(Buffer.from(files[sub+'prompts.json']))
assert.deepEqual([row[1],row[2].replaceAll('""','"'),row[3],row[4]],
  [id,prompts.staticPrompt,sub+'recording.mp4',sub+'cover.png'])
assert.equal(recipe.id,id)
assert.equal(recipe.staticPrompt,prompts.staticPrompt)
assert.deepEqual(recipe.dynamicPrompts??[],prompts.dynamicPrompts)
if(track){
  const [src,data]=await Promise.all([readFile(track),readFile(project)])
  assert.equal(hash(src),meta.tourSHA256)
  assert.equal(hash(data),meta.projectSHA256)
  assert.deepEqual(recording(parse(src),recipe),{id,frames:cameras,manifest,prompts})
}
for(const name of ['first-frame.png','cover.png']){
  const b=Buffer.from(files[sub+name])
  assert.equal(b.readUInt32BE(16),width)
  assert.equal(b.readUInt32BE(20),height)
}
const raw=i=>'frames/'+String(i).padStart(5,'0')+'.png'
assert.equal(hash(await get(raw(0))),meta.files[sub+'first-frame.png'])
assert.notEqual(meta.files[sub+'cover.png'],meta.files[sub+'first-frame.png'])

const command=(file,args)=>execFileSync(file,args,{cwd:root,windowsHide:true,maxBuffer:64<<20})
const probe=parse(command('ffprobe',['-v','error','-threads','2','-show_entries',
  'stream=codec_type,codec_name,pix_fmt,width,height,r_frame_rate,avg_frame_rate,duration_ts,time_base:frame=best_effort_timestamp_time,width,height',
  '-of','json',row[3]]))
assert.equal(probe.streams.length,1)
const s=probe.streams[0]
assert.deepEqual([s.codec_type,s.codec_name,s.pix_fmt,s.width,s.height,s.avg_frame_rate,s.r_frame_rate],
  ['video','h264','yuv420p',width,height,fps+'/1',fps+'/1'])
const [n,d]=s.time_base.split('/').map(Number)
const durationMs=s.duration_ts*n*1000/d
const length=4*Math.floor((Math.floor(durationMs*fps/1000)-1)/4)+1
assert.ok(length>=9)
assert.equal(durationMs,prompts.durationMs)
assert.equal(durationMs,meta.durationMs)
assert.equal(probe.frames.length,length)
assert.equal(cameras.length,length)
assert.deepEqual([meta.width,meta.height,meta.fps,meta.frames],[width,height,fps,length])
const times=probe.frames.map(frame=>{
  assert.equal(frame.width,width)
  assert.equal(frame.height,height)
  return Number(frame.best_effort_timestamp_time)
})
const proxy=[]
let j=0,worstDriftMs=0
for(let i=0;i<length;i++){
  const t=i/fps
  while(j<length-1&&(times[j]+times[j+1])/2-times[0]<t)j++
  assert.equal(i,j,'Nearest-timestamp sampling would skip or duplicate a frame')
  const drift=Math.abs(times[i]-times[0]-t)
  assert.ok(drift<1e-6)
  worstDriftMs=Math.max(worstDriftMs,drift*1000)
  assert.ok(Math.abs(cameras[i].time-cameras[0].time-t)<1e-7)
  if(i%4===0)proxy.push(j)
}
assert.equal(proxy.length%3,0)
const schedule=[]
for(let k=0;k<proxy.length;k+=3){
  const startMs=Math.max(0,4*k-3)*1000/fps,endMs=(4*(k+3)-3)*1000/fps
  const events=prompts.dynamicPrompts.flatMap((e,i)=>e.startMs<endMs&&e.endMs>startMs?[i]:[])
  schedule.push({startMs,endMs,events})
}
assert.equal(schedule.at(-1).endMs,durationMs)
const decode=(source,filter=[])=>command('ffmpeg',['-nostdin','-v','error','-xerror','-threads','2','-i',source,...filter,
  '-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','-'])
const sample=[...new Set([0,...prompts.dynamicPrompts.slice(0,16).map(e=>
  Math.floor((e.startMs+e.endMs)*fps/2000)),length-1])]
const pixels=width*height*3
const decoded=decode(row[3],['-vf','select='+sample.map(i=>'eq(n\\,'+i+')').join('+')])
assert.equal(decoded.length,pixels*sample.length)
const rgbMAE=sample.map((i,k)=>{
  const ref=decode(raw(i))
  assert.equal(ref.length,pixels)
  let sum=0
  for(let p=0;p<pixels;p++)sum+=Math.abs(decoded[k*pixels+p]-ref[p])
  return {frame:i,meanAbsoluteError:sum/pixels}
})
const report={id,zipSHA256:meta.zipSHA256,zipBytes:bundle.byteLength,paths,sourceVerified:!!track,
  width,height,fps,durationMs,decoded:times.length,worstDriftMs,proxyShape:[3,proxy.length,height,width],
  eventCount:prompts.dynamicPrompts.length,chunks:schedule.length,
  chunksWithOneEvent:schedule.filter(c=>c.events.length===1).length,rgbMAE}
await writeFile(join(root,'validation.json'),JSON.stringify({...report,proxy,schedule},null,2)+'\n')
console.log(JSON.stringify(report,null,2))
