import {readFile,writeFile,mkdtemp,mkdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {sustain,signature,timing,pressTiming} from './index.mjs'
import {trace} from './trace.mjs'
import {dist} from '../../../actors/math.mjs'

const [dir,out,mode]=process.argv.slice(2)
if(mode&&mode!=='--press')throw Error('仅支持 --press 追加脚掌减速段')
if(!dir||!out)throw Error('需要原始走位目录和独立输出目录')
const read=async name=>JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))
const report=await read('report')
await mkdir(out,{recursive:true})
const target=await mkdtemp(join(resolve(out),'run-'))
const save=(name,data)=>writeFile(join(target,name+'.json'),JSON.stringify(data),{flag:'wx'})
console.log(target)
let controlPhase
const summary={previewOnly:true,timing:mode?pressTiming:timing,cases:{}}
for(const name of ['forward','reverse']){
  const src=await read(name+'.take')
  const {actor:id,crate:boxId}=src.metadata.port.extras
  const expected=report.results[name].source
  const request={id,boxId,signature:expected,controlPhase,timing:summary.timing}
  const result=await sustain(src,request,null,trace)
  assert.ok(result.result,'缺少受力阶段')
  const {original,driver,result:v,phase,floor}=result
  controlPhase??=phase
  assert.equal(await signature(original.raw),report.results[name].proof)
  assert.equal(await signature(driver.project),v.project.metadata.sustain.body.reference)
  const token=await signature(v.raw)
  await save(name+'.take',v.project)
  await save(name,v.raw)
  const reopened=JSON.parse(await readFile(join(target,name+'.take.json'),'utf8'))
  const replay=await trace(reopened,{id,boxId})
  assert.equal(await signature(replay.raw),token)
  assert.deepEqual(replay.hits,v.hits)
  const rows=v.raw.frames
  let boneMM=0
  for(const {joints} of rows)for(const side of ['Left','Right']){
    for(const [u,w] of [['Thigh','Shin'],['Shin','Foot'],['Foot','Toes']]){
      const length=j=>dist(j[side+u],j[side+w])
      boneMM=Math.max(boneMM,1000*Math.abs(length(joints)-length(original.raw.frames[0].joints)))
    }
  }
  const originalFrames=original.raw.frames.length
  const metrics=x=>({source:x.raw.source,stats:x.measured.stats,pressure:x.pressure})
  const boxMM=Math.max(...rows.map((r,i)=>1000*dist(r.box.position,driver.raw.frames[i].box.position)))
  const body=v.project.metadata.sustain.body
  const record={original:metrics(original),driver:metrics(driver),final:metrics(v),proof:token,
    phase:await signature(phase),replay:true,floor,originalFrames,frames:rows.length,boneMM,boxMM,
    recovery:Math.max(...phase.map((p,i)=>i?p-phase[i-1]:0)),
    peakLean:Math.max(...body.angles),peakShiftMM:body.peakShiftMM,
    contactsAfterBody:rows.filter((r,i)=>JSON.stringify(r.contacts)!==JSON.stringify(driver.raw.frames[i].contacts)).length}
  summary.cases[name]=record
  await save(name+'.hits',v.hits)
  console.log(name,record.frames,record.recovery,record.boneMM,record.final.pressure)
}
await save('report',summary)
