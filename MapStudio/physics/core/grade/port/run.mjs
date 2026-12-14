import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join,basename} from 'node:path'
import {createHash} from 'node:crypto'
import {actors,scene,createSession,createTake} from '../../../index.mjs'
import {dist,sub} from '../../../actors/math.mjs'
import {edited,controls} from '../../studio/edit.mjs'
import {forViewport,bake,lanes} from '../../studio/bake.mjs'
import {hash} from '../recheck/replay.mjs'
import {audit} from '../drive/audit.mjs'
import {stageWalk} from './index.mjs'

const [root,projectFile,exchangePath,config,motion]=process.argv.slice(2)
if(!root||!projectFile||!exchangePath)throw Error('请提供输出目录、保存的造境作品及配套交换包')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'run-'))
console.log(out)
const load=async path=>JSON.parse(await readFile(path,'utf8'))
const save=async (name,value)=>{
  const file=join(out,name+'.json')
  await writeFile(file,JSON.stringify(value))
  return file
}
const sha=buf=>createHash('sha256').update(buf).digest('hex')
const cfg=await load(config??new URL('./example.json',import.meta.url))
const raw=await readFile(motion??new URL('../../../../../Assets/StreamingAssets/Locomotion/82_08.bvh',import.meta.url))
const clip=actors.readBVH(raw.toString(),cfg.fps,undefined,{startFrame:cfg.startFrame,hz:cfg.hz})
const digest=sha(await readFile(projectFile))
const map=await scene.loadScene(projectFile,{exchangePath,fps:cfg.fps})
const poses=map.bodies.map(({id,name,kind,position,rotation,scale,source,geometry})=>
  ({id,name,kind,position,rotation,scale,sourceId:source.id,geometry}))
const original=hash(map.bodies)
const {project,driven,extras,diagnostics,sample}=stageWalk(map,clip,cfg)
assert.equal(hash(map.bodies),original)
const {id}=cfg
const {grade,port}=driven.metadata
const source={name:basename(projectFile),sha256:digest,world:port.world,revision:map.revision,
  coordinates:map.coordinates,worldSHA256:port.worldSHA256,meshCount:Object.keys(map.meshes).length,
  bodies:poses,triangles:port.geometry.map(g=>({...g,available:map.meshes[g.original].triangles}))}
const capture={name:motion?basename(motion):'82_08.bvh',sha256:sha(raw),start:clip.startFrame,end:clip.mapping.at(-1).sourceFrame,
  stride:clip.stride,fps:cfg.fps,hz:clip.hz,frames:clip.samples.length}
for(const obj of [project,driven]){
  obj.metadata.port.motion=capture
  obj.metadata.port.projectSHA256=digest
  obj.metadata.walkChoices=cfg.routes.filter(v=>v.offset.some(x=>x!==0)&&!v.boxPosition)
    .map(v=>({value:v.offset,label:v.label,note:'按原始山道重新拟合步态。'}))
}
const report={capture,source:{...source,bodies:poses.length},port:driven.metadata.port,fit:grade.fit,
  diagnostics:diagnostics.reduce((a,d)=>({...a,[d.code]:(a[d.code]??0)+1}),{}),routes:[]}
await save('source',source)
await save('layout',cfg)
const checkPoses=take=>{
  const live=take.systems.scene.scene.bodies
  for(const p of poses){
    const actual=live.find(b=>b.id===p.id)
    assert.ok(actual)
    for(const key of ['position','rotation','scale'])assert.deepEqual(actual[key],p[key])
    const patch=port.geometry.find(v=>v.id===p.id)
    if(patch)assert.equal(patch.original,p.geometry)
    assert.equal(actual.geometry,patch?.excerpt??p.geometry)
  }
  assert.equal(live.length-poses.length,5)
}
function floorCheck(take){
  const support=[],all=[],faces=new Set()
  for(const [tick,f] of take.frames.entries())for(const side of ['Left','Right']){
    for(const [joint,radius] of [['Foot',.045],['Toes',.020]]){
      const point=f.actors[0].joints[side+joint]
      const h=sample(point)
      assert.ok(h.valid&&h.body===grade.bedId&&h.unit==='m')
      const hit={tick,side,joint,point,face:h.face,primitive:h.primitive,floor:h.point[1],gapMM:1000*(point[1]-h.point[1]-radius)}
      all.push(hit)
      faces.add(h.primitive+'/'+h.face)
      if(take.metadata.grade.supports.some(w=>w.side===side&&tick>=w.start&&tick<=w.end))support.push(hit)
    }
  }
  const maxSupportMM=Math.max(...support.map(p=>Math.abs(p.gapMM)))
  assert.ok(maxSupportMM<.001)
  return {all,stats:{measurements:all.length,support:support.length,maxSupportMM,faces:faces.size,
    range:[Math.min(...all.map(p=>p.floor)),Math.max(...all.map(p=>p.floor))]}}
}
function route(row){
  let take=row.offset.some(v=>v!==0)?edited(driven,{action:'actor',id,value:row.offset}):structuredClone(driven)
  if(row.boxPosition){
    const p=take.systems.rigid.bodies.find(b=>b.id===extras.crate).position
    take=edited(take,{action:'move',id:extras.crate,value:sub(row.boxPosition,p)})
  }
  take.title=cfg.title+' · '+row.label
  take.metadata.port.route=row
  checkPoses(take)
  return take
}

const inputs=cfg.routes.map(route)
if(inputs.length>=3&&cfg.routes[2].boxPosition){
  assert.equal(hash(inputs[1].frames),hash(inputs[2].frames))
  assert.equal(hash(inputs[0].systems.rigid),hash(inputs[1].systems.rigid))
}
const starter=structuredClone(project)
starter.title=cfg.title+' · 贴坡初稿'
await save('source-walk.take',starter)
for(const [i,t] of inputs.entries())await save(i+'-port.take',t)
const session=createSession(inputs[0])
const mainHash=hash(session.project)
for(const [i,input] of inputs.entries()){
  const before=hash(session.project)
  const preview=session.propose(input)
  assert.equal(hash(session.project),before)
  const file=join(out,i+'-port.take.json')
  const saved=await load(file)
  assert.equal(hash(saved),hash(preview.project))
  session.approve(preview.id)
  const floor=floorCheck(saved)
  await save(i+'-surface',floor.all)
  const {rows,result}=audit(saved)
  await save(i+'-port.trace',rows)
  const tl=createTake(forViewport(saved)),digests=[]
  const cached=bake({length:tl.length,fps:tl.fps,dispose:tl.dispose,at(t){
    const f=tl.at(t)
    digests.push(hash(f))
    return f
  }},()=>{},saved)
  assert.equal(result.digest,hash(digests))
  assert.ok(cached.frames.every(f=>f.actors.length===1&&f.meshPoses.some(m=>m.id===grade.bedId)&&
    f.cloth[0].vertices.length&&f.fields[0].height.length))
  const flags=lanes.map(([label],j)=>[label,cached.frames.filter(f=>f.flags[j]).length])
  const commands=controls(saved).map(o=>({action:o.action,id:o.id,label:o.label}))
  assert.ok(['actor','move','cloth'].every(action=>commands.some(v=>v.action===action)))
  const wetTicks=rows.filter(f=>f.wet).map(f=>f.tick)
  const impacts=rows.flatMap(f=>f.feet.filter(p=>p.footImpulse||p.shinImpulse).map(p=>({
    tick:f.tick,side:p.side,foot:p.footImpulse,shin:p.shinImpulse})))
  const movement=rows.map(r=>dist(r.center,rows[0].center))
  const item={index:i,title:saved.title,sourceHash:hash(saved),surface:floor.stats,result,
    firstWet:wetTicks[0],lastWet:wetTicks.at(-1),impacts,boxPeakMM:1000*Math.max(...movement),
    commands,flags,viewport:{digest:hash(digests),diagnostics:cached.diagnostics,ms:cached.ms}}
  session.approve(session.undo().id)
  assert.equal(hash(session.project),mainHash)
  assert.equal(hash(session.redo().project),hash(input))
  assert.equal(hash(await load(file)),hash(input))
  report.routes.push(item)
  console.log(i,item.title,result.wet,result.boxWet,result.hitTicks.length,result.gateTicks.length,
    result.clothTicks.length,result.footImpulse,result.shinImpulse,result.targetSole.value,result.targetShin.value)
  await save('report',report)
}
if(cfg.stress){
  const trial=route(cfg.stress)
  const {result,rows}=audit(trial,{reverse:false})
  const lowest=Math.min(...rows.map(r=>r.center[1]))
  report.stress={result,lowest,route:cfg.stress}
  await save('rejected.trace',rows)
  console.log('stress',result.targetShin,lowest)
}
assert.equal(sha(await readFile(projectFile)),digest)
assert.equal(hash(map.bodies),original)
report.verified=true
await save('report',report)
