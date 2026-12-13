// From NpcSandbox: node review/battle-poses.mjs [take.json] [output-directory]
// CPU replay of the hero preview. No renderer, texture decoding or model service.
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import * as T from 'three'
import {ensemble} from '../app/ensemble.mjs'
import {choreograph,resolveWards} from '../sdk/director.mjs'
import {validate} from '../sdk/stage.mjs'

const input=process.argv[2]||fileURLToPath(new URL('../examples/eclipse.take.json',import.meta.url))
const out=process.argv[3]||join(tmpdir(),'NpcArc','PoseReport')
const take=resolveWards(validate(JSON.parse(readFileSync(input,'utf8').replace(/^\uFEFF/,''))))
assert(take.genre==='fantasy'&&take.preview==='hero','Expected a fantasy hero take')
const spread=1

async function load(){
  globalThis.self=globalThis
  globalThis.ProgressEvent??=class {}
  globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}})
  const local=path=>readFileSync(new URL('..'+path,import.meta.url))
  const native=globalThis.fetch,urls=[]
  globalThis.fetch=async req=>{
    if(req==='/app/humans/conversation.json')return new Response(local(req))
    assert.match(req.url||req,/^blob:/)
    return native(req)
  }
  T.DefaultLoadingManager.setURLModifier(path=>{
    if(path.startsWith('blob:'))return path
    assert.match(path,/^\/app\/(hero|humans)\/\w+\.glb$/)
    const url=URL.createObjectURL(new Blob([local(path)]))
    urls.push(url)
    return url
  })
  try{return await ensemble(new T.Scene(),null,true)}
  finally{
    globalThis.fetch=native
    T.DefaultLoadingManager.setURLModifier(undefined)
    for(const url of urls)URL.revokeObjectURL(url)
  }
}

const position=bone=>bone.getWorldPosition(new T.Vector3())
const planar=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const extremum=(stats,key,value,frame,side)=>{
  if(!stats[key]||stats[key].value<value)stats[key]={value,frame,side}
}

// The two fitted battle suits have the boots in the same mesh as the tunic.
// Partition the indexed boot vertices once in bind space, before any turns.
function footProbe(person,side,stats){
  const garment=person.body.getObjectByName('FantasyCostume')
  const mesh=garment.getObjectByName('Azurite')||garment.getObjectByName('Cinnabar')
  const attr=mesh.geometry.attributes.position
  const indices=[...new Set(mesh.geometry.index.array)].filter(i=>
    attr.getY(i)<.19&&(attr.getX(i)<0?'R':'L')===side)
  assert(indices.length&&mesh.isSkinnedMesh&&garment.visible)
  const points=indices.map(()=>new T.Vector3())
  let patch,origin,interval
  return (frame,support)=>{
    const ankle=position(person.bones['foot'+side])
    let soleY=Infinity
    for(let j=0;j<indices.length;j++){
      const v=mesh.getVertexPosition(indices[j],points[j]).applyMatrix4(mesh.matrixWorld)
      soleY=Math.min(soleY,v.y)
    }
    assert(Number.isFinite(soleY))
    const row={ankle:ankle.toArray(),soleY,support}
    if(!support){interval=null;return row}
    if(!interval){
      // Keep the same material points through the entire plant, even across
      // a cut. Tracking only the lowest vertex can hide horizontal slip.
      patch=points.filter(v=>v.y<=soleY+.002).map(v=>[v,v.clone()])
      origin=ankle
      interval={side,first:frame,points:patch.length}
      stats.plants.push(interval)
    }
    interval.last=frame
    let drift=0
    for(const [now,start] of patch)drift=Math.max(drift,planar(now,start))
    const ankleDrift=planar(ankle,origin)
    for(const record of [interval,stats]){
      extremum(record,'soleDrift',drift,frame,side)
      extremum(record,'ankleDrift',ankleDrift,frame,side)
      extremum(record,'absSoleY',Math.abs(soleY),frame,side)
    }
    return {...row,drift,ankleDrift}
  }
}

function actorProbe(person,i){
  const {id,name}=take.cast[i]
  const stats={id,name,look:person.look,hipTravelXZ:0,markTravelXZ:0,plants:[],flights:[]}
  const feet=['L','R'].map(side=>footProbe(person,side,stats))
  let oldHip,oldMark,flight
  function sample(frame,shot,p){
    const hip=position(person.bones.root)
    if(oldHip){
      stats.hipTravelXZ+=planar(hip,oldHip)
      stats.markTravelXZ+=planar(p,oldMark)
      extremum(stats,'hipStepXZ',planar(hip,oldHip),frame)
    }
    oldHip=hip
    oldMark=p
    const [L,R]=feet.map((probe,j)=>{
      const u=p.step.swing[j].phase
      return probe(frame,p.air===0&&(u===0||u===1))
    })
    const kind=p.kinetics.kind
    if(p.air>0){
      if(!flight){
        flight={shot,kind,first:frame}
        stats.flights.push(flight)
      }
      flight.last=frame
      extremum(flight,'air',p.air,frame)
      extremum(flight,'lowerSoleY',Math.min(L.soleY,R.soleY),frame)
      extremum(flight,'hipY',hip.y,frame)
    }else if(flight){
      flight.landing=frame
      flight=null
    }
    return {id,kind,mark:[p.x,p.air,p.z],hip:hip.toArray(),down:p.down,L,R}
  }
  return {sample,stats}
}

const place=await load(),frames=[]
let probes
for(let frame=0;frame<take.frames;frame++){
  const {i,cue,t,duration,poses}=choreograph(take,frame,spread)
  const people=place(take,frame,spread,cue,t,duration)
  probes??=people.map(({person},j)=>actorProbe(person,j))
  frames.push({frame,shot:i+1,actors:probes.map((p,j)=>p.sample(frame,i+1,poses[j]))})
}
const actors=probes.map(p=>p.stats)
const summary={input:basename(input),frames:take.frames,fps:take.fps,spread,
  coordinates:'World XYZ metres, right handed, floor Y=0. Frames zero-based inclusive, shots one-based.',
  tracks:'hip = posed pelvis bone. mark = SDK X, air, Z. Travel sums XZ displacement between frames.',
  plants:'Scheduled stance, not force data. Maximum XZ drift since onset for the ankle and the same skinned vertices within 2 mm of the initial sole minimum.',
  flights:'Scheduled air > 0. Landing is the next frame. lowerSoleY is the peak of the lower of the two measured boot minima.',
  actors}
mkdirSync(out,{recursive:true})
const json=(key,value)=>typeof value==='number'?+value.toFixed(8):value
writeFileSync(join(out,'summary.json'),JSON.stringify(summary,json,2)+'\n')
writeFileSync(join(out,'samples.json'),JSON.stringify(frames,json)+'\n')
console.log(out,summary.input,take.frames,'frames',take.fps,'fps')
console.table(actors.map(({id,hipTravelXZ,plants,soleDrift,ankleDrift,absSoleY,flights})=>({
  id,hipTravelXZ,plants:plants.length,soleDrift:soleDrift?.value,ankleDrift:ankleDrift?.value,
  absSoleY:absSoleY?.value,flights:flights.length,leaps:flights.filter(f=>f.kind==='cast').length
})))
