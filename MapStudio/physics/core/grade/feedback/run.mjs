import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createSession,createTake} from '../../../index.mjs'
import {add,sub,rotate,dist} from '../../../actors/math.mjs'
import {hash} from '../recheck/replay.mjs'
import {audit} from '../drive/audit.mjs'
import {feedbackPreview} from './index.mjs'

const [root,src,...indices]=process.argv.slice(2)
if(!root||!src)throw Error('需要独立输出目录和上轮驱动报告目录')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'run-'))
console.log(out)
const read=async file=>JSON.parse(await readFile(file,'utf8'))
const write=async (file,obj)=>{
  const p=join(out,file+'.json')
  await writeFile(p,JSON.stringify(obj))
  return p
}
const base=await read(join(src,'report.json'))
assert.equal(base.verified,true)
const report={routes:[]}
function inspect(take,points){
  const timeline=createTake(take)
  try{
    return points.map(({tick,side})=>{
      const frame=timeline.at(tick),id=take.metadata.grade.id
      const state=frame.channels.rigid.proxies.find(p=>p.actor===id&&p.joint===side+'Shin')
      const foot=frame.channels.rigid.proxies.find(p=>p.actor===id&&p.joint===side+'Foot')
      const joints=frame.actors.find(a=>a.id===id).joints
      const knee=joints[side+'Shin'],ankle=joints[side+'Foot']
      const axis=rotate(state.rotation,[0,dist(knee,ankle)/2,0])
      const endA=sub(state.position,axis),endB=add(state.position,axis)
      return {tick,side,knee,ankle,endA,endB,kneeMM:dist(knee,endA)*1000,ankleMM:dist(ankle,endB)*1000,
        splitMM:dist(endB,foot.position)*1000,heelMM:foot.error*1000}
    })
  }finally{timeline.dispose()}
}
function checkProject(source,project){
  const restored=structuredClone(project)
  const p=restored.systems.rigid.proxies
  const id=source.metadata.grade.id
  for(const [i,q] of source.systems.rigid.proxies.entries()){
    if(q.actor!==id||!['LeftFoot','LeftShin','RightFoot','RightShin'].includes(q.joint))continue
    for(const k of q.end?['maxTorque','recoveryRate']:['maxTorque']){
      if(Object.hasOwn(q,k))p[i][k]=q[k]
      else delete p[i][k]
    }
  }
  assert.deepEqual(restored,source)
}
for(const route of base.routes){
  const {index,id}=route
  if(indices.length&&!indices.includes(String(index)))continue
  const original=route.outcomes.original
  const input=join(src,index+'-finer.take.json')
  const take=await read(input),session=createSession(take)
  const {project,diagnostics}=feedbackPreview(session.project,{id})
  checkProject(take,project)
  const offer=session.propose(project)
  const candidate=await read(await write(index+'-feedback.take',offer.project))
  assert.equal(hash(candidate),hash(project))
  const {result:after,rows}=audit(candidate)
  const before=route.outcomes.finer
  const old=await read(join(src,index+'-finer.trace.json'))
  await write(index+'-feedback.trace',rows)
  assert.equal(before.cloth,after.cloth)
  assert.equal(before.gate,after.gate)
  assert.equal(before.stance.targetGap,after.stance.targetGap)
  assert.equal(before.stance.targetDrift,after.stance.targetDrift)
  assert.equal(before.wet,after.wet)
  assert.equal(hash(take),hash(session.project))
  session.approve(offer.id)
  const undo=session.undo()
  session.approve(undo.id)
  assert.equal(hash(take),hash(session.project))
  assert.equal(hash(session.redo().project),hash(project))
  const repeats=audit(session.project,{reverse:false})
  assert.equal(repeats.result.digest,before.digest)
  const worst=[before.targetShin,after.targetShin,before.split,after.split]
  const points=worst.filter((p,i)=>worst.findIndex(w=>w.tick===p.tick&&w.side===p.side)===i)
  const probes=(t,trace)=>inspect(t,points).map(p=>{
    const f=trace[p.tick].feet.find(w=>w.side===p.side)
    assert.ok(Math.abs(f.kneeError-p.kneeMM)<1e-7&&Math.abs(f.ankleError-p.ankleMM)<1e-7)
    return {...p,targetShin:f.targetShin,actualShin:f.actualShin,shinImpulse:f.shinImpulse,footImpulse:f.footImpulse}
  })
  const comparison={index,id,original,before,after,diagnostics,undo:repeats.result.digest,
    reference:probes(take,old),candidate:probes(candidate,rows)}
  report.routes.push(comparison)
  console.log(index,'shin at worst previous frame',before.targetShin.tick,comparison.candidate[0].targetShin,
    'max',after.targetShin,'heel',after.heelError,'sole',after.targetSole,'travel',after.boxTravel)
  assert.equal(hash(take),hash(await read(input)))
  await write('report',report)
}
assert.ok(report.routes.length)
report.verified=true
await write('report',report)
