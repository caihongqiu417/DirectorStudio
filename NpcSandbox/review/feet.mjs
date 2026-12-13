// From NpcSandbox: node review/feet.mjs [take.json] [report.json]
// CPU only. Load the same local GLBs, pose solver and skinning as the preview.
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {basename} from 'node:path'
import assert from 'node:assert/strict'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {ensemble} from '../app/ensemble.mjs'
import {blockingAt,contacts} from '../sdk/blocking.mjs'

const input=process.argv[2]||fileURLToPath(new URL('../examples/letter.take.json',import.meta.url))
const output=process.argv[3]||new URL('feet.json',import.meta.url)
const take=JSON.parse(readFileSync(input,'utf8').replace(/^\uFEFF/,''))
const {cast,cues,fps}=take
const walking=cues.filter(c=>['approach','retreat'].includes(c.action))
assert(walking.length,'No approach or retreat cues in '+basename(input))

async function load(){
  globalThis.self=globalThis
  globalThis.ProgressEvent??=class {constructor(type,data){Object.assign(this,{type},data)}}
  globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}})
  const local=path=>readFileSync(new URL('..'+path,import.meta.url))
  const blobs=[],fetch=globalThis.fetch
  T.DefaultLoadingManager.setURLModifier(path=>{
    if(path.startsWith('blob:'))return path
    assert.match(path,/^\/app\/humans\/Harbor\w+\.glb$/)
    const url=URL.createObjectURL(new Blob([local(path)]))
    blobs.push(url)
    return url
  })
  globalThis.fetch=async req=>{
    if(req==='/app/humans/conversation.json')return new Response(local(req))
    assert((req.url||req).startsWith('blob:'),'Unexpected network request')
    return fetch(req)
  }
  try{
    const original=new Map()
    for(const name of ['HarborScholar','HarborPilot']){
      const {scene}=await new GLTFLoader().loadAsync('/app/humans/'+name+'.glb')
      const boots=scene.getObjectByName('Boots')
      original.set(boots.material.name,boots.geometry)
    }
    return {place:await ensemble(new T.Scene(),null),original}
  }
  finally{
    globalThis.fetch=fetch
    T.DefaultLoadingManager.setURLModifier(undefined)
    for(const url of blobs)URL.revokeObjectURL(url)
  }
}

const {place,original}=await load()
const mm=x=>+((x*1000).toFixed(3))
const planar=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const v=new T.Vector3()

// Classify vertices by their strongest skin influence once. Never split at a
// world-space X threshold: the actor can turn or cross their legs.
function shoeSides(mesh){
  assert(mesh?.isSkinnedMesh,'Missing Boots skin')
  const {skinIndex,skinWeight}=mesh.geometry.attributes
  const sides={L:[],R:[]}
  for(let i=0;i<skinWeight.count;i++){
    let k=0
    for(let j=1;j<4;j++)if(skinWeight.getComponent(i,j)>skinWeight.getComponent(i,k))k=j
    const bone=mesh.skeleton.bones[skinIndex.getComponent(i,k)]
    const side=bone.name.at(-1)
    assert(sides[side],'Boot vertex with no side on '+bone.name)
    sides[side].push(i)
  }
  assert(sides.L.length&&sides.R.length)
  return sides
}

function sample(mesh,indices,ankle,frame,support){
  let y=Infinity
  for(const i of indices){
    mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld)
    y=Math.min(y,v.y)
  }
  assert(Number.isFinite(y)&&Number.isFinite(ankle.y))
  if(!support)return {frame,ankle:ankle.y,sole:y}
  if(!support.patch){
    // Track material points, not whichever vertex happens to be lowest now.
    support.patch=[]
    for(const i of indices){
      mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld)
      if(v.y<=y+.002)support.patch.push([i,v.clone()])
    }
    support.ankle=ankle
    support.first=frame
    support.min=support.max=y
    support.soleDrift=support.ankleDrift=0
    support.worst=frame
  }
  support.last=frame
  support.min=Math.min(y,support.min)
  support.max=Math.max(y,support.max)
  support.ankleDrift=Math.max(support.ankleDrift,planar(ankle,support.ankle))
  for(const [i,start] of support.patch){
    mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld)
    const drift=planar(v,start)
    if(drift>support.soleDrift){support.soleDrift=drift;support.worst=frame}
  }
  return {frame,ankle:ankle.y,sole:y}
}

function measure(cue,spread,take,casting){
  const i=cast.findIndex(c=>c.id===cue.actor)
  const first=Math.max(0,cue.frame-1),end=Math.min(take.frames-1,cue.frame+cue.frames)
  const feet=['L','R'].map(side=>({side,intervals:[],rows:[],before:[]}))
  let sides,model,origin,raw,travel=0
  for(let frame=first;frame<=end;frame++){
    const c=cues.findLast(c=>c.frame<=frame)
    const {person,at}=place(take,frame,spread,c,(frame-c.frame)/fps,c.frames/fps)[i]
    const mesh=person.body.getObjectByName('Boots')
    sides??=shoeSides(mesh)
    model??=mesh.material.name
    // Same skeleton, world transform and animation sample; only the weights
    // differ. Keep the imported skin out of the scene.
    if(!raw){
      raw=mesh.clone()
      raw.geometry=original.get(model)
      assert.deepEqual(shoeSides(raw),sides)
    }
    raw.matrixWorld.copy(mesh.matrixWorld)
    raw.bindMatrixInverse.copy(mesh.bindMatrixInverse)
    origin??=at.clone()
    travel=Math.max(travel,planar(origin,at))
    const step=blockingAt(take,frame,spread)[i].step
    for(const [j,foot] of feet.entries()){
      const u=step?.swing[j].phase
      const swinging=u>0&&u<1
      if(swinging)foot.current=foot.base=null
      else if(!foot.current){
        foot.intervals.push(foot.current={})
        foot.before.push(foot.base={})
      }
      const ankle=person.bones['foot'+foot.side].getWorldPosition(new T.Vector3())
      foot.rows.push(sample(mesh,sides[foot.side],ankle,frame,foot.current))
      if(foot.base)sample(raw,sides[foot.side],ankle,frame,foot.base)
    }
  }
  const report={casting,spread,actor:cue.actor,model,action:cue.action,frame:cue.frame,travelMm:mm(travel)}
  for(const [j,{side,intervals,rows,before}] of feet.entries()){
    const peak=rows.reduce((a,b)=>a.sole>b.sole?a:b)
    const mark=cue.frame+Math.ceil(contacts[j]*fps-1e-9)
    const base=rows[0]
    const liftError=r=>Math.abs((r.sole-base.sole)-(r.ankle-base.ankle))
    const worst=before.reduce((a,b)=>a.soleDrift>b.soleDrift?a:b)
    report[side]={
      importedSkin:{soleY:[mm(Math.min(...before.map(s=>s.min))),mm(Math.max(...before.map(s=>s.max)))],
        soleDrift:mm(worst.soleDrift),worst:worst.worst},
      support:intervals.map(s=>({frames:[s.first,s.last],soleY:[mm(s.min),mm(s.max)],
        soleDrift:mm(s.soleDrift),ankleDrift:mm(s.ankleDrift),worst:mm(s.soleDrift)?s.worst:null})),
      maxLiftError:mm(Math.max(...rows.map(liftError))),
      peak:[peak.frame,mm(peak.ankle),mm(peak.sole)],
      contact:intervals.length>1?rows.filter(r=>Math.abs(r.frame-mark)<=1).map(r=>[r.frame,mm(r.ankle),mm(r.sole)]):[]
    }
  }
  return report
}
// Keep the action, facing and position identical while changing only the skin.
const alternate={...take,cast:cast.map((p,i)=>{
  const current=['scholar','pilot'].includes(p.appearance)?p.appearance:i%2?'pilot':'scholar'
  return {...p,appearance:current==='pilot'?'scholar':'pilot'}
})}
const report={input:basename(input),fps,units:'mm, world Y=0, inclusive frames',
  support:'Scheduled stance. Drift = max XZ displacement since onset, tracking the same vertices within 2 mm of lowest sole at onset.',
  samples:'Peak and contact rows [frame, ankle Y, sole Y]. Contact includes +/-1 frame. Lift error compares vertical changes.',
  runs:walking.flatMap(c=>[1,1.22].flatMap(s=>[measure(c,s,take,'original'),measure(c,s,alternate,'alternate')]))}
writeFileSync(output,JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify(report))
