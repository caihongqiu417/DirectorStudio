import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {scene,createSession} from '../../../index.mjs'
import {createIndexedFloor} from '../cells.mjs'
import {livePreview,fitBed,bedClearance} from './index.mjs'
import {measure,hash,max} from './measure.mjs'

const base=process.env.ZAOJING_REVIEW??join(homedir(),'Documents/ZaojingReview')
const core=join(base,'CinePhysics-1213/core')
const input=process.argv[2]??join(core,'ensemble02')
const comparison=process.argv[3]??join(core,'grade/run-zmlK6i')
const root=join(core,'grade/live')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'run-'))
console.log(out)
const load=async (d,p)=>JSON.parse(await readFile(join(d,p+'.json'),'utf8'))
const save=(p,o)=>writeFile(join(out,p+'.json'),JSON.stringify(o))
const map=await scene.loadScene(join(base,'dock-shift01/dressed.zaojing'),{exchangePath:join(base,'engines/dock-v2/exchange')})
const sample=createIndexedFloor(map)
const bed=map.bodies.find(b=>b.kind==='terrain')
const bedId=bed.id
const report={revision:map.revision,bedId,geometry:bed.geometry,versions:{},sweep:[]}

// Preserve the original map and serialize only the visible terrain excerpt.
// The new mesh key is a hash of the excerpt, never the source GLB identity.
function attachMesh(project){
  const host=project.systems.scene.scene
  const obj=host.bodies.find(b=>b.id===bedId)
  assert.equal(obj.geometry,bed.geometry)
  const [x,z,X,Z]=project.metadata.grade.fit.bounds
  const positions=[],indices=[],faces=[]
  for(const [pi,part] of map.meshes[obj.geometry].primitives.entries()){
    const p=part.positions
    for(let i=0;i<part.indices.length;i+=3){
      const a=3*part.indices[i],b=3*part.indices[i+1],c=3*part.indices[i+2]
      if(Math.max(p[a],p[b],p[c])<x||Math.min(p[a],p[b],p[c])>X||
         Math.max(p[a+2],p[b+2],p[c+2])<z||Math.min(p[a+2],p[b+2],p[c+2])>Z)continue
      for(const k of [a,b,c]){
        indices.push(indices.length)
        positions.push(p[k],p[k+1],p[k+2])
      }
      faces.push([pi,i/3])
    }
  }
  const primitive={positions,indices,material:0},key=hash(primitive)
  host.meshes??={}
  host.meshes[key]={hash:key,source:bed.geometry,sourceFaces:faces,triangles:faces.length,primitives:[primitive]}
  obj.geometry=key
  obj.surfaces=[{id:bedId+'/excerpt',primitive:0,triangles:faces.length,material:0,role:'floor',origin:'mesh'}]
  project.metadata.grade.geometry={original:bed.geometry,excerpt:key,triangles:faces.length}
  return key
}

const files=['original','moved']
const pairs=[]
for(const label of files){
  const source=await load(input,'dock.'+label+'.take')
  const reference=await load(comparison,label)
  const id=source.frames[0].actors[0].id
  const {project,flatCollision}=livePreview(source,id,{revision:map.revision,sample,bedId,
    waterId:source.systems.environment.surfaces.find(s=>s.kind==='water').id})
  attachMesh(project)
  const entry={label,source,reference,id,project,flatCollision,boxId:source.dynamicIds[0]}
  pairs.push(entry)
  const options=project.metadata.grade
  report.fit=options
  assert.deepEqual(project.frames.map(f=>f.actors[0].joints),reference.frames.map(f=>f.after))
  assert.equal(hash(source),hash(await load(input,'dock.'+label+'.take')))
}
assert.deepEqual(pairs[0].project.systems,pairs[1].project.systems)
for(const cell of [.45,.32,.26,.21,.18,.15]){
  const {shapes}=fitBed({sample,body:bedId,cell,bounds:report.fit.fit.bounds,floor:report.fit.sourceFloor})
  const q=bedClearance(shapes),trial={cell,shapes:shapes.length}
  for(const {label,project,id} of pairs){
    const track=project.metadata.grade.supports,rig=project.systems.actors.tracks[id].rig
    const gaps=[]
    for(const c of track)for(let t=c.start;t<=c.end;t++){
      const j=project.frames[t].actors[0].joints
      gaps.push(1000*q(j[c.side+'Foot'],rig.heel),1000*q(j[c.side+'Toes'],rig.toe))
    }
    trial[label]={maxAbsMM:max(gaps.map(Math.abs)),meanAbsMM:gaps.reduce((s,x)=>s+Math.abs(x),0)/gaps.length}
  }
  report.sweep.push(trial)
}
function digestSummary(label,r){
  console.log(label,JSON.stringify({firstGate:r.gate.first,cloth:r.cloth,box:r.box,
    actorWet:r.actorWet.count,boxWet:r.boxWet.count,peakWaveMM:r.peakWaveMM,
    terrainMM:r.mm.terrainSupport.max,followMM:r.mm.followError.max,actualOverlapMM:r.mm.solvedHeelToBoxes.min,
    goalSupportMM:r.mm.boxSupport}))
}
async function review(label,project,{source,boxId,reference}){
  const stem='dock.'+label
  await save(stem+'.take',project)
  const reopened=await load(out,stem+'.take')
  assert.equal(hash(reopened),hash(project))
  const {rows,result}=measure(reopened,{sample,source,bedId,boxId,reference})
  await save(stem+'.trace',rows)
  report.versions[label]=result
  digestSummary(label,result)
  await save('report',report)
  return result
}
for(const row of pairs){
  await review(row.label+'-source',row.source,{...row,reference:null})
  await review(row.label+'-flat-collision',row.flatCollision,row)
}
const session=createSession(pairs[0].project)
const a=await review('original',session.project,pairs[0])
const candidate=session.propose(pairs[1].project)
const b=await review('moved',candidate.project,pairs[1])
assert.equal(hash(session.project),hash(pairs[0].project))
session.approve(candidate.id)
const undo=session.undo()
const c=await review('undo',undo.project,pairs[0])
session.approve(undo.id)
assert.equal(hash(session.project),hash(pairs[0].project))
assert.equal(hash(session.redo().project),hash(pairs[1].project))
assert.equal(a.hash,c.hash)
assert.ok(a.gate.count&&a.cloth.count&&!b.gate.count&&!b.cloth.count&&b.box.count)
for(const {label,source} of pairs){
  const version=report.versions[label]
  assert.ok(version.peakWaveMM>0&&version.boxWet.count&&version.actorWet.count&&!version.limited.count)
  assert.ok(version.mm.terrainSupport.max<.001&&version.mm.terrainSupport.min>-.001)
  assert.ok(version.mm.followError.max<report.versions[label+'-flat-collision'].mm.followError.max)
  assert.equal(hash(source),hash(await load(input,'dock.'+label+'.take')))
}
report.verified=true
await save('report',report)
