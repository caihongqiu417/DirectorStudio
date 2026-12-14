import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createSession,createTake} from '../../../index.mjs'
import {backend,observe} from '../bedmesh/solve.mjs'
import {routebound,signature} from './index.mjs'
import {cost} from './cost.mjs'

const [base,dir,audit]=process.argv.slice(2)
const load=async (home,s)=>JSON.parse(await readFile(join(home,s+'.json'),'utf8'))
const {request,records}=await load(dir,'report')
const [entry]=records
const {name}=entry
const old=await load(base,name+'.take'),raw=await load(base,name)
const input=(await load(base,'report')).records.find(x=>x.name===name)
assert.equal(input.token,request.signature)
assert.equal(input.proof,request.proof)
const {project}=await routebound(old,raw,request)
const reopened=await load(dir,name+'.take')
assert.deepEqual(reopened,project)
assert.equal(await signature(project),entry.token)
const unmodified=structuredClone(project.systems)
if(request.mannequin){
  const agents=systems=>systems.rigid.proxies
  const check=key=>p=>p.actor===request.id&&p.joint===key
  for(const side of ['Left','Right']){
    const orig=agents(old.systems).find(check(side+'Shin'))
    const a=agents(unmodified).find(check(side+'Shin')),b=agents(unmodified).find(check(side+'Thigh'))
    for(const [key,defaultValue] of [['mass',1.5],['maxForce',300],['maxTorque',20]]){
      assert(Math.abs(a[key]+b[key]-(orig[key]??defaultValue))<=1e-9)
    }
    Object.assign(a,orig)
    for(const k of Object.keys(a))if(!Object.hasOwn(orig,k))delete a[k]
    unmodified.rigid.proxies.splice(agents(unmodified).indexOf(b),1)
  }
}
assert.deepEqual(unmodified,old.systems)
const history=createSession(old)
const preview=history.propose(reopened)
assert.deepEqual(history.project,old)
assert.deepEqual(history.approve(preview.id),reopened)
assert.deepEqual(history.approve(history.undo().id),old)
assert.deepEqual(history.approve(history.redo().id),reopened)
const measured=await observe(history.project,{...request,floorId:old.metadata.grade.bedId})
assert(measured.hits.some(h=>Object.entries(h.hits).some(([joint,v])=>/(Shin|Foot)$/.test(joint)&&v>1e-6)))
for(const k of ['hits','steps','response']){
  assert.equal(await signature(measured[k]),entry[k])
  assert.deepEqual(measured[k],await load(dir,name+'.'+k))
}
assert.deepEqual(measured.raw,await load(dir,name))
assert.equal(await signature(measured.raw),entry.proof)
const metrics=cost(raw,measured.raw,project.metadata.routebound)
assert(metrics.boneMM<1e-5)
assert(metrics.actor.Pelvis.lateral<=60.00001)
const timeline=createTake(project,{rigid:backend})
try{
  for(const i of [timeline.length-1,measured.hits[0]?.tick??1,0,timeline.length-1]){
    const frame=timeline.at(i),box=frame.bodies.find(b=>b.id===request.boxId).proxies[0]
    assert.deepEqual(frame.actors[0].joints,measured.raw.frames[i].joints)
    assert.deepEqual(box.position,measured.raw.frames[i].box.position)
    assert.deepEqual(box.rotation,measured.raw.frames[i].box.rotation)
  }
}finally{timeline.dispose()}
if(audit){
  const surface=await load(audit,'summary'),strict=await load(audit,'strict'),bed=await load(audit,'bed')
  for(const s of [surface,bed]){
    assert.equal(s.source,entry.token)
    assert.equal(s.proof,entry.proof)
    assert.equal(s.quick,false)
  }
  assert.equal(surface.sampled.samples,1+(project.frames.length-1)*project.systems.rigid.hz/project.fps)
  console.log('入箱、离箱、联合时段与箱地',surface.sampled.closest.gapMM,surface.impulses.directSeparatedSteps,
    ...[1,3,5].map(k=>strict[k].longestMS),bed.closest.gapMM)
}
console.log(name,'原件、重开、撤销重做、子步与回拖一致',JSON.stringify(metrics))
