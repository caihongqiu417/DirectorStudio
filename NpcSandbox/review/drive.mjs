// Real dressed actors, no renderer. From NpcSandbox: node review/drive.mjs
// [take.json ...] [--rows] [--spread=1.15]. Distances in mm, times in s.
import {readFileSync} from 'node:fs'
import {basename} from 'node:path'
import assert from 'node:assert/strict'
import * as T from 'three'
import {ensemble} from '../app/ensemble.mjs'
import {choreograph,directing,directTake} from '../sdk/director.mjs'

globalThis.self=globalThis
globalThis.ProgressEvent??=class {constructor(type,opt){Object.assign(this,{type},opt)}}
globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}})
const local=path=>readFileSync(new URL('..'+path,import.meta.url))
const native=globalThis.fetch,urls=[]
globalThis.fetch=async path=>path==='/app/humans/conversation.json'?new Response(local(path)):native(path)
T.DefaultLoadingManager.setURLModifier(path=>{
  if(path.startsWith('blob:'))return path
  assert.match(path,/^\/app\/(hero|humans)\/\w+\.glb$/)
  const url=URL.createObjectURL(new Blob([local(path)]))
  urls.push(url)
  return url
})
const place=await ensemble(new T.Scene(),null,true)
for(const url of urls)URL.revokeObjectURL(url)
const args=process.argv.slice(2),inputs=args.filter(a=>!a.startsWith('--'))
const spread=Number(args.find(a=>a.startsWith('--spread='))?.slice(9)??1)
const point=b=>b.getWorldPosition(new T.Vector3())
const mm=x=>Math.round(x*1e6)/1e3
const vertex=new T.Vector3()
const skinned=(o,k)=>o.getVertexPosition(k,vertex).applyMatrix4(o.matrixWorld)
const byMesh=new WeakMap()
function indices(mesh){
  if(!byMesh.has(mesh)){
    const {index,attributes:{position}}=mesh.geometry
    byMesh.set(mesh,index?Array.from(new Set(index.array)):Array.from({length:position.count},(_,i)=>i))
  }
  return byMesh.get(mesh)
}
// Positive separation of the two projected intervals proves no intersection.
// A negative result needs a triangle-level test and is NOT penetration depth.
function extent(body,axis){
  let high=-Infinity
  body.traverseVisible(o=>{
    if(o.isSkinnedMesh)for(const k of indices(o))high=Math.max(high,skinned(o,k).dot(axis))
  })
  return high
}
function shoe(mesh,side){
  const {position,skinIndex,skinWeight}=mesh.geometry.attributes
  const sole=indices(mesh).filter(i=>{
    if(position.getY(i)>.15)return false
    let k=0
    for(let j=1;j<4;j++)if(skinWeight.getComponent(i,j)>skinWeight.getComponent(i,k))k=j
    return mesh.skeleton.bones[skinIndex.getComponent(i,k)].name.endsWith(side)
  })
  assert(sole.length)
  let patch=null
  const record={maxY:0,drift:0,stanceError:0}
  function measure(frame,u){
    let low=Infinity
    for(const k of sole)low=Math.min(low,skinned(mesh,k).y)
    record.maxY=Math.max(record.maxY,mm(low))
    if(u>0&&u<1)patch=null
    else{
      if(patch===null){
        record.land=frame
        patch=sole.filter(k=>skinned(mesh,k).y<low+.002).map(k=>[k,skinned(mesh,k).clone()])
      }
      record.stanceError=Math.max(record.stanceError,mm(Math.abs(low)))
      for(const [k,start] of patch){
        const v=skinned(mesh,k)
        record.drift=Math.max(record.drift,mm(Math.hypot(v.x-start.x,v.z-start.z)))
      }
    }
    return mm(low)
  }
  return {record,measure}
}

function run(take,c){
  const {fps}=take
  const {a,b,poses}=choreograph(take,c.frame,spread)
  const axis=new T.Vector3(poses[b].x-poses[a].x,0,poses[b].z-poses[a].z).normalize()
  const reverse=axis.clone().negate()
  function sample(f){
    const {cue,t,duration}=choreograph(take,f,spread)
    const actors=place(take,f,spread,cue,t,duration)
    const {body,bones}=actors[a].person
    return {body,bones,other:actors[b].person.body,hip:point(bones.root),chest:point(bones.spine01)}
  }
  const start=sample(c.frame),mesh=start.body.getObjectByName('Azurite')??start.body.getObjectByName('Cinnabar')
  const feet=['L','R'].map(s=>shoe(mesh,s))
  const rows=[],samples=new Map()
  let clearance=Infinity,peak=0,last,air=0
  const first=Math.max(0,c.frame-1),end=Math.min(take.frames-1,c.frame+c.frames)
  for(let f=first;f<=end;f++){
    const {body,bones,other,hip,chest}=sample(f)
    const pos=choreograph(take,f,spread).poses[a]
    const heights=feet.map(({measure},j)=>measure(f,pos.step?.swing[j].phase))
    if(Math.min(...heights)>1)air++
    clearance=Math.min(clearance,-extent(body,axis)-extent(other,reverse))
    const velocity=last?hip.clone().sub(last).dot(axis)*fps:0
    peak=Math.max(peak,velocity)
    last=hip
    samples.set(f,[...hip.toArray(),...point(bones.footL).toArray(),...point(bones.footR).toArray()])
    rows.push([f,mm(hip.clone().sub(start.hip).dot(axis)),mm(hip.y),mm(chest.sub(start.chest).dot(axis)),...heights,mm(velocity)])
  }
  for(const f of [end,first,c.frame+6,c.frame+13,c.frame+20,first]){
    if(!samples.has(f))continue
    const {hip,bones}=sample(f)
    assert.deepEqual([...hip.toArray(),...point(bones.footL).toArray(),...point(bones.footR).toArray()],samples.get(f))
  }
  const to=choreograph(take,end,spread).poses[a]
  return {frame:c.frame,fps,spread,actor:mesh.name,travel:mm(Math.hypot(to.x-poses[a].x,to.z-poses[a].z)),
    peakHipMmPerSec:mm(peak),minSkinSeparationAlongTravel:mm(clearance),airFrames:air,
    feet:feet.map(x=>x.record),deepest:rows.reduce((a,b)=>a[2]<b[2]?a:b),
    ...(args.includes('--rows')?{columns:'frame hipForward hipY chestForward soleL soleR hipMmPerSec',rows}:{})}
}
if(!inputs.length)inputs.push('examples/afterbell.take.json','examples/storm.take.json')
for(const input of inputs){
  const original=JSON.parse(readFileSync(input,'utf8').replace(/^\uFEFF/,''))
  // Always evaluate the same hero policy used for the captured contact phases.
  const take=original.preview==='hero'?original:directTake(original)
  if(args.includes('--swap'))take.cast=take.cast.map(c=>({...c,appearance:c.appearance==='pilot'?'scholar':'pilot'}))
  const drives=take.cues.filter(c=>directing(take,c).kind==='drive')
  assert(drives.length,'No drive cue')
  for(const c of drives)console.log(JSON.stringify({input:basename(input),...run(take,c)}))
}
