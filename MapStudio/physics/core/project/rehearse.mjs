// Package measured alternatives as edits on the same immutable source clip.
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createTake,createSession} from '../../index.mjs'
import {skeleton} from './contact/prepare.mjs'
import {choices,choose} from './model.mjs'
import {fromPackage,savePackage} from './browser.mjs'
import {sha} from './pack.mjs'
import {bake,forViewport} from '../studio/bake.mjs'
import {edited,controls} from '../studio/edit.mjs'

const [studio,plans,measurements,rigs,walk]=process.argv.slice(2)
const out=await mkdtemp(join(studio,'../rehearse-'))
console.log(out)
const load=async (dir,file)=>JSON.parse(await readFile(join(dir,file+'.json'),'utf8'))
const save=(file,obj)=>writeFile(join(out,file+'.json'),JSON.stringify(obj),{flag:'wx'})
const render=take=>bake(createTake(forViewport(take)),undefined,take)
const world=p=>[-p.x,p.y,p.z]
const rotation=q=>[q.x,-q.y,-q.z,q.w]
const summary=[]
const hashes=await load(rigs,'report')
for(const i of [0,1]){
  const take=await load(studio,i+'.original.take')
  const plan=await load(plans,'early'+i+'.plan')
  const verified=await load(measurements,i)
  const captured=await load(rigs,i+'.unity')
  const updated=skeleton(captured)
  const candidate=await readFile(join(plans,'early'+i+'.directorpack'))
  assert.equal(verified.source,plan.source)
  assert.equal(verified.copy,plan.copy)
  assert.equal(verified.copy,hashes[i].sha)
  assert.equal(verified.copy,await sha(candidate))
  assert(verified.rewindExact&&verified.intactFromExchange&&verified.intactRelease)
  assert.equal(verified.after.bodyPairs,0)
  assert(verified.after.handPairs<=verified.before.handPairs)
  const n=take.native
  const reference=n.samples.find(s=>s.pose)
  const original=choose(take,choices(take).find(c=>n.samples[c.index]===reference))
  assert.equal(await sha(await savePackage(original,render(original))),plan.source)
  const variant=structuredClone(reference)
  variant.approach=plan.edits
  for(const [t,f] of variant.frames.entries()){
    const results=verified.after.frames[t],before=verified.before.frames[t]
    const {row}=results
    assert.equal(row.tick,t)
    assert(updated[t].actors.length)
    assert.equal(t,before.row.tick)
    assert.equal(reference.frames[t].channels.surfaces.pairs,before.pairs)
    const count=x=>Object.values(x.handPairs).reduce((n,v)=>n+v,0)
    reference.frames[t].channels.surfaces.handPairs=count(before)
    f.channels.surfaces={pairs:results.pairs,handPairs:count(results)}
    f.bodies[0].position=world(row.position)
    f.bodies[0].rotation=rotation(row.rotation)
    for(const a of f.actors){
      const joints=updated[t].actors.find(b=>a.id===b.id).joints
      a.joints=joints
      for(const [side,h] of Object.entries(a.hands)){
        const sample=row.hands.find(r=>r.actor===a.id&&r.hand.toLowerCase()===side)
        h.palm=world(sample.palm)
        h.wrist=world(sample.wrist)
        h.rotation=rotation(sample.rotation)
        assert(Math.hypot(...joints[sample.hand+'Hand'].map((x,i)=>x-h.wrist[i]))<1e-5)
        for(const digit of Object.keys(h.fingers)){
          const k=sample.hand+digit[0].toUpperCase()+digit.slice(1)
          h.fingers[digit]=[1,2,3].map(j=>joints[k+j]).filter(Boolean)
        }
      }
    }
  }
  n.samples.push(variant)
  take.metadata.description='可试“持物避让”。交接前微调手腕，保留松手和落地。时间线分别标出手与道具、两手相交。'
  const session=createSession(take)
  const pending=session.propose(choose(take,choices(take).at(-1)))
  const cache=render(pending.project)
  const flags=cache.frames.filter(f=>f.flags[5]).map(f=>f.tick)
  assert.deepEqual(session.project,take)
  const approved=await savePackage(session.approve(pending.id),cache)
  assert.equal(await sha(approved),plan.copy)
  const opened=await fromPackage(approved,'new.directorpack',[take])
  opened.validate(render(opened.source))
  assert.deepEqual(opened.source.native.active.approach,plan.edits)
  assert.equal(await sha(await savePackage(session.approve(session.undo().id),render(take))),n.signature)
  await save(i+'.original.take',take)
  summary.push({i,copy:plan.copy,original:n.signature,flags,choice:n.samples.length-1,undo:true})
  console.log(summary.at(-1))
}
const stage=await load(studio,'dock.original.take')
const report=await load(walk,'report')
const key=report.decision.suggestion
const choice=report.versions[key]
const target=await load(walk,key+'.take')
const value=[choice.xFromSource,0,choice.zFromSource]
stage.metadata.walkChoices=[{label:'走位 · 试走另一条路线',value,
  note:'参考试拍的支撑脚漂移更小，碰箱时机也会改变。可继续修改数值。'}]
const control=controls(stage).find(c=>c.value===value)
const candidate=edited(stage,control)
assert(!candidate.metadata.walkChoices)
let error=0
for(const [i,f] of target.frames.entries()){
  const joints=candidate.frames[i].actors[0].joints
  for(const [id,p] of Object.entries(f.actors[0].joints))
    error=Math.max(error,Math.hypot(...p.map((x,k)=>x-joints[id][k])))
}
assert(error<1e-6)
const cache=render(candidate)
const tick=choice.deepestToe.tick
console.log({key,error,tick,details:cache.frames[tick].details})
assert(cache.frames[tick].flags[5])
assert(cache.frames[tick].details.some(x=>x.includes(choice.toeIntrusionMM.toFixed(2))))
const hits=cache.frames.filter(f=>f.flags[2]).length
summary.push({key,error,value,tick,hits,details:cache.frames[tick].details})
await save('dock.original.take',stage)
await save('report',summary)
