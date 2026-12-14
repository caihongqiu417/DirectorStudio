import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createSession} from '../../../index.mjs'
import {dist} from '../../../actors/math.mjs'
import {edited} from '../../studio/edit.mjs'
import {hash} from '../recheck/replay.mjs'
import {audit} from '../drive/audit.mjs'
import {motionCandidate} from './index.mjs'

const [input,dir]=process.argv.slice(2)
const read=async f=>JSON.parse(await readFile(f,'utf8'))
const report=await read(join(dir,'report.json'))
assert.ok(report.verified&&report.routes.length>1)
const out=await mkdtemp(join(dir,'reblock-'))
console.log(out)
const rows=[]
for(const [j,{index}] of report.routes.entries()){
  const {index:to,base}=report.routes[(j+1)%report.routes.length]
  const source=await read(join(dir,index+'-placement.take.json'))
  const target=await read(join(input,to+'-feedback.take.json'))
  const layer=await read(join(dir,index+'-display.json'))
  const id=source.metadata.grade.id
  const joints=f=>f.actors.find(a=>a.id===id).joints
  const origin=t=>joints(t.metadata.levelWalk.frames[0]).Pelvis
  // The workbench edit is expressed in metres to six decimal places.
  const value=origin(target).map((v,k)=>Math.round((v-origin(source)[k])*1e6)/1e6)
  const session=createSession(source)
  const offer=session.propose(edited(source,{action:'actor',id,value}))
  const moved=offer.project
  assert.equal(hash(session.project),hash(source))
  assert.deepEqual(moved.systems.rigid,source.systems.rigid)
  assert.throws(()=>motionCandidate(moved,layer),/轨道/)
  const maxJointMM=Math.max(...moved.frames.flatMap((f,tick)=>Object.entries(joints(f)).map(
    ([k,p])=>1000*dist(p,joints(target.frames[tick])[k]))))
  assert.ok(maxJointMM<.001)
  session.approve(offer.id)
  const {result}=audit(session.project)
  session.approve(session.undo().id)
  assert.equal(hash(session.project),hash(source))
  assert.equal(hash(session.redo().project),hash(moved))
  const consistent={cloth:base.cloth===result.cloth,gate:base.gate===result.gate,
    water:base.wet===result.wet&&base.boxWet===result.boxWet,box:hash(base.hitTicks)===hash(result.hitTicks)}
  const row={index,to,value,maxJointMM,consistent,travelDeltaMM:result.boxTravel-base.boxTravel,
    waveDeltaMM:result.wavePeak-base.wavePeak,shinDeltaMM:result.targetShin.value-base.targetShin.value,
    digestSame:result.digest===base.digest,result}
  console.log(index,to,maxJointMM,consistent,row.travelDeltaMM,row.shinDeltaMM,row.digestSame)
  rows.push(row)
  await writeFile(join(out,'report.json'),JSON.stringify({rows,verified:rows.length===report.routes.length}))
}
