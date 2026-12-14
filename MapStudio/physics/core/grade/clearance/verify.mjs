import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createSession,createTake} from '../../../index.mjs'
import {clearance,signature} from './index.mjs'
import {observe} from './observe.mjs'

const [before,run,name='forward',audit]=process.argv.slice(2)
const load=async (dir,base)=>JSON.parse(await readFile(join(dir,base+'.json'),'utf8'))
const source=await load(before,name+'.take'),draft=await load(run,name+'.take')
const report=await load(run,name+'.report'),meta=draft.metadata.clearance
const {actor:id,crate:boxId}=source.metadata.port.extras
assert.equal(await signature(source),meta.source)
assert.equal(await signature(draft),report.source)
const options={signature:meta.source,id,footRate:meta.footRate,toeMM:meta.shoes?.[0].mm,
  cell:meta.bed&&Math.max(meta.bed.after.dx,meta.bed.after.dz)}
const {project}=await clearance(source,options)
assert.equal(await signature(project),report.source)
assert.deepEqual(draft.frames,source.frames)
assert.deepEqual(draft.systems.scene.scene.meshes,source.systems.scene.scene.meshes)
for(const key of Object.keys(source.systems).filter(k=>!['rigid','scene'].includes(k)))
  assert.deepEqual(draft.systems[key],source.systems[key])
for(const [i,b] of source.systems.rigid.bodies.entries())if(b.id!==source.metadata.grade.bedId)
  assert.deepEqual(draft.systems.rigid.bodies[i],b)
for(const [i,p] of source.systems.rigid.proxies.entries()){
  const after=structuredClone(draft.systems.rigid.proxies[i])
  if(p.actor===id&&p.joint.endsWith('Foot')){
    after.recoveryRate=p.recoveryRate
    after.shapes.at(-1).offset=p.shapes.at(-1).offset
  }
  assert.deepEqual(after,p)
}
// Exercise session semantics in memory only. The test never saves a user approval.
const session=createSession(source)
const staged=session.propose(draft)
assert.deepEqual(session.project,source)
session.discard(staged.id)
assert.throws(()=>session.approve(staged.id))
assert.deepEqual(session.approve(session.propose(draft).id),draft)
assert.deepEqual(session.approve(session.undo().id),source)
assert.deepEqual(session.approve(session.redo().id),draft)

const {raw,stats,steps}=await observe(session.project,{id,boxId})
assert.equal(await signature(raw),report.proof)
assert.equal(await signature(await load(run,name)),report.proof)
assert.deepEqual(stats,report.stats)
const saved=await load(run,name+'.contact')
assert.deepEqual(steps.filter(s=>s.hits.length).map(s=>({t:s.t,hits:s.hits,
  walls:s.support.filter(c=>c.id===project.metadata.grade.bedId&&Math.abs(c.normal[1])<.5)})),saved)
const tl=createTake(draft)
try{
  const peak=report.frame.tick??Math.floor(tl.length/2)
  const box=frame=>frame.bodies.find(b=>b.id===boxId).proxies[0]
  for(const t of [tl.length-1,peak,0,tl.length-1]){
    const f=tl.at(t)
    for(const k of ['position','rotation','size'])assert.deepEqual(box(f)[k],raw.frames[t].box[k])
    assert.deepEqual(f.actors.find(a=>a.id===id).joints,raw.frames[t].joints)
  }
}finally{tl.dispose()}
console.log(name,'重建、重开、回拖、撤销重做和受力轨迹一致',stats.best,stats.total)
if(audit){
  const summary=await load(audit,'summary'),strict=await load(audit,'strict')
  assert.equal(summary.source,report.source)
  assert.equal(summary.proof,report.proof)
  assert.equal(summary.sampled.samples,(draft.frames.length-1)*draft.systems.rigid.hz/draft.fps+1)
  assert.equal(summary.quick,false)
  console.log('联合 1/3/5 毫米时长',...[1,3,5].map(k=>strict[k].longestMS),
    '最深间隙',summary.sampled.closest.gapMM,'对应部位脱离',summary.impulses.directSeparatedSteps)
}
