// Local library assembly for independently verified, collision-free returns.
// Never guess that the original box trajectory's contacts apply to a hull.
import assert from 'node:assert/strict'
import {join,basename,resolve} from 'node:path'
import {mkdtemp,readFile,writeFile} from 'node:fs/promises'
import R from '@dimforge/rapier3d-compat'
import {choices,choose} from '../model.mjs'
import {fromPackage,savePackage} from '../browser.mjs'
import {sha} from '../pack.mjs'
import {renderStage} from './runtime.mjs'

const [origin,copies,readback,audit]=process.argv.slice(2).map(s=>resolve(s))
const read=async(dir,name)=>JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))
const out=await mkdtemp(join(copies,'../library-'))
console.log(out)
const write=(name,doc)=>writeFile(join(out,name+'.json'),JSON.stringify(doc),{flag:'wx'})
const report=await read(origin,'report')
const run=await read(readback,'run')
assert(run.nullGfx&&run.rewindChecked&&!run.track)
assert.equal((await read(audit,'run')).stage,basename(readback))
await R.init()
const result=[]
for(const receipt of await read(copies,'report')){
  const i=receipt.i
  const entry=report.find(r=>r.i===i)
  const sample=await read(origin,i+'.original.take')
  const pkg=await readFile(join(copies,i+'-landing.directorpack'))
  const target=await sha(pkg)
  assert.equal(receipt.original,entry.copy)
  assert.equal(receipt.copy,target)
  assert(receipt.undo&&receipt.actorExact&&receipt.rewind&&receipt.maxHeightErrorMm<.001)
  assert.equal(target,run.inputs[i])
  assert.equal(target,await sha(await readFile(join(readback,i+'.directorpack'))))
  assert.equal(receipt.frames,sample.frames.length)
  const sweep=await read(audit,i+'.sweep'),hands=await read(audit,String(i))
  const {states}=await read(readback,i+'.states')
  assert.equal(hands.length,receipt.frames)
  assert.equal(states.length,hands.length)
  assert.equal(sweep.length,hands.length-1)
  // Each empty sweep row certifies the start, the open interval and (on the
  // final segment) its end. Abort on ambiguous or flagged segments.
  assert(sweep.every((s,t)=>s.tick===t&&Number.isInteger(s.checks)&&s.checks>=0&&s.rows.length===0))
  const rows=hands.map(({tick,hands,lowestY},t)=>{
    assert.equal(t,tick)
    assert.equal(tick,states[t].row.tick)
    assert(Number.isFinite(lowestY)&&hands.length===4&&hands.every(h=>Number.isFinite(h.skinMm)))
    return {tick,pairs:0,handPairs:0,nextPairs:0,nextHandPairs:0,uncertain:0}
  })
  const proof={schema:'cine/sweep@1',model:'linear-corresponding-vertices',copy:target,
    fps:sample.fps,rows,events:[]}
  sample.native.landingReviews=[{base:entry.copy,sweep:proof}]
  const prior=choose(sample,choices(sample)[entry.choice])
  const before=await renderStage(prior,R)
  assert.equal(await sha(await savePackage(prior,before)),entry.copy)
  const applied=choose(prior,{id:prior.native.id,action:'landing'})
  const after=await renderStage(applied,R)
  assert.equal(await sha(await savePackage(applied,after)),target)
  assert.deepEqual(after.intervals,{total:sweep.length,issues:0})
  assert.deepEqual(after.frames.slice(0,prior.native.active.start),before.frames.slice(0,prior.native.active.start))
  const opened=await fromPackage(pkg,'candidate.directorpack',[sample])
  const replay=await renderStage(opened.source,R)
  opened.validate(replay)
  assert.deepEqual(replay.frames,after.frames)
  assert.deepEqual(replay.landing,after.landing)
  const {first,lowest}=after.landing
  assert.equal(first.gapMm,receipt.firstStepMm)
  assert.equal(lowest.gapMm,receipt.minimumStepMm)
  const {choice,copy,original}=entry
  const id=sample.native.id
  const row={i,id,choice,original,base:copy,copy:target,first,lowest,intervals:sweep.length,start:prior.native.active.start}
  await write(i+'.original.take',sample)
  console.log(i,target,first,lowest)
  result.push(row)
}
assert(result.length)
await write('report',result)
