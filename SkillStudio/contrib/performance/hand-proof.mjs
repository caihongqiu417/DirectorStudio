import {out} from './build.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'

const get=name=>readFile(join(out,name+'.json'),'utf8').then(JSON.parse)
const clip=name=>join(out,name+'.mp4')
function stream(name){
  const result=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',clip(name)],{windowsHide:true})).streams[0]
  assert.equal(result.avg_frame_rate,'30/1')
  assert.equal(+result.nb_frames,120)
  return {width:result.width,height:result.height,rate:result.avg_frame_rate,frames:+result.nb_frames}
}
async function track(name){
  const rows=await get(name)
  assert.deepEqual(rows.map(r=>r.frame),Array.from({length:120},(_,i)=>i))
  return rows
}
const files=['range-wide','range-small','range-short','turn-before','turn-after','turn-clean','turn-reverse']
const [wide,small,short,before,after,clean,reverse]=await Promise.all(files.map(track))
const ranges=[wide,small,short].map((rows,i)=>{
  const hit=rows.find(r=>r.contacts.length)
  const targets=hit.contacts.map(c=>c.target)
  assert.deepEqual(targets,i?[2]:[2,3])
  const air=[1,2].map(j=>{
    const lifted=rows.filter(r=>r.heights[j]>.000001)
    return {first:lifted.at(0)?.frame,last:lifted.at(-1)?.frame,peak:Math.max(...rows.map(r=>r.heights[j]))}
  })
  assert.equal(air[1].peak,i?0:air[0].peak)
  assert.ok(air[0].peak>.54&&air[0].peak<=.551)
  assert.equal(rows[0].area,i?1.56:2.6)
  assert.equal(rows.at(-1).area,0)
  return {area:rows[0].area,targets,time:hit.contacts[0].time,air}
})
let maxError=0
for(const [i,x] of before.entries()){
  const y=after[i]
  for(const k of ['angle','contacts','palm','heights','id','area'])assert.deepEqual(x[k],y[k])
  for(const row of [clean[i],reverse[i]]){
    for(const k of ['angle','contacts','palm','heights','id'])assert.deepEqual(y[k],row[k])
    assert.ok(Math.abs(y.extent-row.extent)<1e-6)
  }
  assert.equal(clean[i].area,0)
  assert.equal(reverse[i].area,y.area)
  maxError=Math.max(maxError,y.gripError)
  if(i<=12||i>=72)assert.ok(Math.abs(y.extent-x.extent)<1e-6)
  if(i>=15&&i<=69)assert.ok(Math.abs(y.extent/x.extent-1.45)<1e-6)
}
const turns=(after[72].angle-after[12].angle)/(Math.PI*2)
assert.ok(Math.abs(turns-3)<1e-6&&maxError<1e-6)
const outsideHost=(await get('host-extent')).filter(r=>!r.inside&&Math.abs(r.ratio-1)>1e-6)
const sizes=[10,11,12,13,14,15,21,69,70,71,72,73,74].map(f=>({f,before:before[f].extent,after:after[f].extent}))
const streams=Object.fromEntries(files.map(name=>[name,stream(name)]))
function stack(name,inputs){
  execFileSync('ffmpeg',['-y','-v','error',...inputs.flatMap(input=>['-i',clip(input)]),'-filter_complex',
    'hstack=inputs='+inputs.length,'-c:v','libx264','-threads','3','-crf','16','-pix_fmt','yuv420p',clip(name)],{windowsHide:true})
  streams[name]=stream(name)
}
stack('turn-pair',files.slice(3,5))
stack('range-trio',files.slice(0,3))
const result={ranges,turns,maxError,outsideHost,sizes,streams}
await writeFile(join(out,'hand-proof.json'),JSON.stringify(result,null,2))
console.log(JSON.stringify(result))
