import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createSession,createTake} from '../../../index.mjs'
import {loadGuardPair} from '../pushcapture/index.mjs'
import {audit} from '../drive/audit.mjs'
import {hash} from '../recheck/replay.mjs'
import {measure} from '../portguard/measure.mjs'
import {judge} from '../portguard/index.mjs'
import {previewSidestep,signature} from './index.mjs'

const [home,dir]=process.argv.slice(2)
const {before,after,proof}=await loadGuardPair(home)
const load=async name=>JSON.parse(await readFile(join(dir,name),'utf8'))
const rows=await load('manifest.json')
assert.ok(rows.length>0&&new Set(rows.map(r=>r.mm)).size===rows.length)
const out=await mkdtemp(join(dir,'check-'))
console.log(out)
const save=(name,val)=>writeFile(join(out,name+'.json'),JSON.stringify(val),{flag:'wx'})
const original=before.take
const stats={id:proof.id,boxId:proof.boxId}
const hz=original.systems.rigid.hz
assert.equal(hz,192)
const baseline=audit(original,{reverse:false}).result
const reference=audit(after.take,{reverse:false}).result
for(const [row,expected] of [[baseline,proof.before],[reference,proof.after]]){
  assert.equal(row.hitTicks.length,expected.hits)
  assert.ok(Math.abs(row.boxTravel-expected.travel)<1e-6)
}
const report={status:'preview-only',source:before.digest,hz,physics:hash(original.systems),
  baseline,reference,referenceSignature:after.digest,previews:[]}
for(const entry of rows){
  const {mm,offset,candidate}=entry
  assert.ok(Number.isFinite(mm)&&mm>0&&mm/1000>0)
  assert.equal(entry.signature,before.digest)
  assert.deepEqual(offset,[mm/1000,0,0])
  assert.equal(entry.file,mm+'/preview.take.json')
  const saved=await load(entry.file)
  assert.equal(saved.metadata.sidestep.status,'preview')
  assert.equal(await signature(saved),candidate)
  const rebuilt=await previewSidestep(original,{id:proof.id,signature:before.digest,offset})
  assert.equal(rebuilt.candidate,candidate)
  assert.deepEqual(rebuilt.errors,entry.errors)
  for(const k of ['systems','dynamicIds','bodies','fps'])assert.deepEqual(saved[k],original[k])
  assert.deepEqual(saved.frames.map(f=>f.events),original.frames.map(f=>f.events))
  // Local history exercise on a cloned project only. No decision or changes
  // from this test are saved in the caller's editor or in a take.
  const memory=createSession(original)
  const trial=memory.propose(saved)
  assert.equal(await signature(memory.project),before.digest)
  memory.discard(trial.id)
  assert.equal(await signature(memory.project),before.digest)
  memory.approve(memory.propose(saved).id)
  const {result,rows:trace}=audit(memory.project)
  if(offset.every((value,i)=>value===proof.offset[i])){
    assert.deepEqual(saved.frames,after.take.frames)
    assert.equal(result.digest,reference.digest)
  }
  memory.approve(memory.undo().id)
  const restored=await signature(memory.project)
  assert.equal(restored,before.digest)
  memory.approve(memory.redo().id)
  assert.equal(await signature(memory.project),candidate)
  const frames=[]
  const measured=measure(memory.project,stats,take=>{
    const tl=createTake(take)
    return {length:tl.length,dispose:()=>tl.dispose(),at(tick){
      const frame=tl.at(tick)
      frames.push(hash(frame))
      return frame
    }}
  },()=>{})
  const replay=hash(frames)
  assert.equal(replay,result.digest)
  memory.approve(memory.undo().id)
  assert.equal(await signature(memory.project),before.digest)
  const reasons=judge(proof.before,measured)
  const keyFrame=trace[reference.targetShin.tick]
  const record={...entry,measured,result,replay,reasons,history:{isolated:true,restored,redo:candidate},
    referenceTick:keyFrame.tick,referenceFrame:keyFrame}
  await save(mm+'.trace',trace)
  report.previews.push(record)
  console.log(mm,result.targetShin,result.targetSole,result.hitTicks,result.boxTravel,reasons)
}
assert.equal((await loadGuardPair(home)).before.digest,before.digest)
assert.equal(await signature(original),before.digest)
await save('report',report)
