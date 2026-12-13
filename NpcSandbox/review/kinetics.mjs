// node review/kinetics.mjs [path/to/take.json]
// CPU-only rehearsal. With a take, measure the actual preview incl. dialogue,
// turns and travel. Without a take, isolate the acting layer at fixed marks.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {ensemble} from '../app/ensemble.mjs'
import {bindKinetics} from '../app/kinetics.mjs'
import {bindSoles} from '../app/boots.mjs'

globalThis.self=globalThis
globalThis.ProgressEvent??=class {constructor(type,data){Object.assign(this,{type},data)}}
globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}})
const local=file=>readFileSync(new URL('..'+file,import.meta.url))
const fetch=globalThis.fetch
globalThis.fetch=async req=>{
  const path=req.url||req
  if(path.startsWith('/app/humans/'))return new Response(local(path))
  assert(path.startsWith('blob:'))
  return fetch(req)
}
const world=o=>o.getWorldPosition(new T.Vector3())
const orient=o=>o.getWorldQuaternion(new T.Quaternion())
const degrees=180/Math.PI
const take=process.argv[2]?JSON.parse(readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/,'')):null
const sequences={
  Scholar:['ready','drive','cast','evade','charge','impact','brace','ready'],
  Pilot:['ready','brace','evade','charge','cast','drive','impact','ready']
}
const fps=take?.fps??30,frames=take?.frames??sequences.Scholar.length*48
const metrics={}
const history=new Map()
const shoes=new WeakMap()
function splitBoots(boots){
  if(shoes.has(boots))return shoes.get(boots)
  const {skinIndex,skinWeight}=boots.geometry.attributes
  const sides={L:[],R:[]}
  for(let i=0;i<skinWeight.count;i++){
    let j=0
    for(let k=1;k<4;k++)if(skinWeight.getComponent(i,k)>skinWeight.getComponent(i,j))j=k
    const side=boots.skeleton.bones[skinIndex.getComponent(i,j)].name.at(-1)
    sides[side].push(i)
  }
  shoes.set(boots,sides)
  return sides
}
function peak(name,value,f,key){
  if(!Number.isFinite(value))throw Error('Nonfinite '+name+' at frame '+f)
  if(!metrics[name]||metrics[name].value<value)metrics[name]={value,frame:f,at:key}
}

function inspect({bones,body},frame,slot,kind){
  const key=slot+' '+kind
  const boots=body.getObjectByName('Boots')
  let lowerSole=Infinity
  const vertex=new T.Vector3()
  for(const s of ['L','R']){
    const wrist=bones['wrist'+s],elbow=bones['lowerarm01'+s]
    const fore=world(wrist).sub(world(elbow))
    const hand=world(bones['finger3-1'+s]).sub(world(wrist))
    const bend=fore.angleTo(hand)*degrees
    const q=orient(wrist),local=orient(elbow).invert().multiply(q)
    const ankle=world(bones['foot'+s])
    const k=key+' '+s
    peak('wristBendDeg',bend,frame,k)
    const last=history.get(slot+s)
    let sole=Infinity
    const skin=i=>boots.getVertexPosition(i,vertex).applyMatrix4(boots.matrixWorld)
    const side=splitBoots(boots)[s]
    for(const i of side)sole=Math.min(sole,skin(i).y)
    lowerSole=Math.min(sole,lowerSole)
    peak('soleBelowGroundMm',Math.max(0,-sole)*1000,frame,k)
    if(!take)peak('soleHeightMm',Math.abs(sole)*1000,frame,k)
    const patch=last?.patch??(take?[]:side.filter(i=>skin(i).y<sole+.002).map(i=>[i,skin(i).clone()]))
    for(const [i,p] of patch){
      const v=skin(i)
      peak('solePatchDriftMm',1000*Math.hypot(v.x-p.x,v.z-p.z),frame,k)
    }
    if(last){
      peak('wristWorldDegPerFrame',q.angleTo(last.q)*degrees,frame,k)
      peak('wristLocalDegPerFrame',local.angleTo(last.local)*degrees,frame,k)
      if(!take)peak('plantedAnkleDriftMm',1000*ankle.distanceTo(last.origin),frame,k)
    }
    history.set(slot+s,{q,local,origin:last?.origin??ankle,patch})
  }
  peak('bothSolesOffGroundMm',Math.max(0,lowerSole)*1000,frame,key)
}

async function isolate(name){
  const data=local('/app/humans/Harbor'+name+'.glb')
  const {scene:body}=await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'')
  body.scale.setScalar(1.1)
  bindSoles(body)
  const bones={}
  body.traverse(o=>{if(o.isBone)bones[o.name]=o})
  body.updateMatrixWorld(true)
  const ground=new T.Box3().setFromObject(body,true).min.y
  const side=name==='Pilot'?1:-1
  const rest=Object.values(bones).map(o=>[o,o.quaternion.clone(),o.position.clone()])
  const limbs=['L','R'].map((s,j)=>{
    const thigh=bones['upperleg01'+s],calf=bones['lowerleg01'+s],foot=bones['foot'+s]
    const target=world(foot),sign=j?-1:1
    target.x-=.042*sign
    target.z+=.037*sign*side
    return {s,j,sign,thigh,calf,foot,flat:orient(foot),target,
      a:world(thigh).distanceTo(world(calf)),b:world(calf).distanceTo(world(foot)),
      arm:bones['upperarm01'+s],elbow:bones['lowerarm01'+s],wrist:bones['wrist'+s],middle:bones['finger3-1'+s]}
  })
  const pose=bindKinetics({bones,limbs})
  for(let frame=0;frame<frames;frame++){
    const index=Math.floor(frame/48),kind=sequences[name][index],t=(frame%48)/fps
    body.position.y=0
    body.quaternion.identity()
    for(const [o,q,p] of rest){o.quaternion.copy(q);o.position.copy(p)}
    pose({kind,t,duration:1.6,stance:1,side},{time:frame/fps,gaze:-side*.31})
    body.position.y=-ground
    body.rotation.y=-side*1.01
    body.updateMatrixWorld(true)
    inspect({body,bones},frame,name,kind)
  }
}
if(take){
  const blobs=[]
  T.DefaultLoadingManager.setURLModifier(path=>{
    if(path.startsWith('blob:'))return path
    const url=URL.createObjectURL(new Blob([local(path)]))
    blobs.push(url)
    return url
  })
  const place=await ensemble(new T.Scene(),null)
  for(let frame=0;frame<frames;frame++){
    const c=take.cues.findLast(c=>c.frame<=frame)
    const people=place(take,frame,1,c,(frame-c.frame)/fps,c.frames/fps)
    for(const [i,{person}] of people.entries())inspect(person,frame,take.cast[i].id,c.action)
  }
  for(const url of blobs)URL.revokeObjectURL(url)
}else for(const name of ['Scholar','Pilot'])await isolate(name)
console.log(JSON.stringify({fps,frames,metrics},null,2))
if(!take){
  assert(metrics.plantedAnkleDriftMm.value<.1)
  assert(metrics.solePatchDriftMm.value<.1&&metrics.soleHeightMm.value<1)
  assert(metrics.wristBendDeg.value<21)
  assert(metrics.wristLocalDegPerFrame.value<10)
  assert(metrics.wristWorldDegPerFrame.value<45)
}
