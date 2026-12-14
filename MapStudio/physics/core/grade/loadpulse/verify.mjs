import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createSession,createTake} from '../../../index.mjs'
import {backend,observe} from '../bedmesh/solve.mjs'
import {loadpulse,signature} from './index.mjs'
import {compare} from '../legclear/measure.mjs'

const [base,oldAudit,dir,audit]=process.argv.slice(2)
const load=async (home,s)=>JSON.parse(await readFile(join(home,s+'.json'),'utf8'))
const {request,records}=await load(dir,'report')
const [entry]=records
const {name}=entry
const old=await load(base,name+'.take'),raw=await load(base,name)
const input=(await load(base,'report')).records.find(x=>x.name===name)
assert.equal(input.token,request.signature)
assert.equal(input.proof,request.proof)
const {project}=await loadpulse(old,raw,await load(oldAudit,'summary'),request)
const reopened=await load(dir,name+'.take')
assert.deepEqual(reopened,project)
assert.equal(await signature(project),entry.token)
assert.deepEqual(project.systems,old.systems)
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
const metrics=compare(raw,measured.raw)
assert(metrics.peaks.lengthMM.value<1e-5)
for(const key of ['supportMM','PelvisXZMM','LeftFootXZMM','RightFootXZMM'])assert.equal(metrics.peaks[key].value,0)
assert.deepEqual(measured.raw.frames.slice(0,metrics.first),raw.frames.slice(0,metrics.first))
const {side,peak,direction,options}=project.metadata.loadpulse.plan
assert.deepEqual(project.frames.slice(metrics.last+1),old.frames.slice(metrics.last+1))
if(options.minAdvance!==undefined){
  const advance=(frames,i)=>direction.reduce((sum,k,n)=>sum+k*(frames[i].legs[side].knee[n]-
    frames[i-1].legs[side].knee[n]),0)
  for(let i=peak.w.start+1;i<=peak.w.end;i++)assert(
    advance(measured.raw.frames,i)>=options.minAdvance*advance(raw.frames,i)-1e-8)
}
const timeline=createTake(project,{rigid:backend})
try{
  for(const i of [timeline.length-1,metrics.first,0,timeline.length-1]){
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
