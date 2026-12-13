import { Euler, Quaternion } from 'three'
import { check, hostPose, unityPoint, vector, zero, one, pose, normal, rad, unique } from './space.mjs'

function key(p) {
  const [x,y,z] = vector(p.rotation??zero)
  return {
    tick:p.frame??0,position:unityPoint(p.position??zero),angles:[x*rad,-y*rad,-z*rad],
    scale:vector(p.scale??one),curve:p.curve??'Smooth',
    incoming:unityPoint(p.inHandle??zero),outgoing:unityPoint(p.outHandle??zero)
  }
}

function keyPose(k) {
  return pose(k.position,new Quaternion().setFromEuler(new Euler(...k.angles,'YXZ')),k.scale)
}

function interpolate(track,tick) {
  let a = track.base, b
  for (const k of track.keys) {
    if (k.tick>tick) { b=k; break }
    a=k
  }
  if (!b || a.curve==='Hold') return keyPose(a)
  let t = (tick-a.tick)/Math.max(1,b.tick-a.tick)
  if (a.curve==='Smooth') t=t*t*(3-2*t)
  const s=1-t, mix=(a,b)=>a.map((v,i)=>s*v+t*b[i])
  const position = a.curve==='Bezier' ? a.position.map((v,i)=>
    s**3*v+3*s*s*t*(v+a.outgoing[i])+3*s*t*t*(b.position[i]+b.incoming[i])+t**3*b.position[i]) :
    mix(a.position,b.position)
  return keyPose({position,angles:mix(a.angles,b.angles),scale:mix(a.scale,b.scale)})
}

export function atTick(track,tick) {
  const pose = interpolate(track,tick), bake = track.bake
  if (bake && tick>=bake.start) {
    const index = Math.min(tick-bake.start,bake.poses.length-1)
    return {...pose,...bake.poses[index],scale:bake.scale??pose.scale,poseSource:'bake',poseIndex:index}
  }
  return {...pose,poseSource:track.keys.length?'motion':'placement'}
}

function trackFor(p,scene) {
  const keys = (p.motion??[]).map(key).sort((a,b)=>a.tick-b.tick)
  check(keys.every((k,i)=>Number.isInteger(k.tick) && k.tick>=0 && k.tick!==keys[i-1]?.tick),'Invalid motion keys '+p.id)
  const track = {base:key(p),keys}
  const b = p.bake
  if (p.physics?.enabled && b?.poses?.length) {
    track.bake = {start:b.start,input:b.input,scale:b.fixedScale?vector(b.startScale):null,
      poses:b.poses.map(v=>{
        const {position,rotation}=hostPose('director',v)
        return {position,rotation}
      })}
    for (const [i,h] of (b.hits??[]).entries()) scene.events.push({
      type:'scene.bakedHit',id:p.id+'/hits/'+i,body:p.id,tick:h.frame,other:h.other,
      point:unityPoint(h.point),normal:normal(unityPoint(h.normal)),relativeSpeed:h.relativeSpeed,
      remainingFrame:h.remainingFrame,origin:'director/bake'
    })
  }
  return track
}

function directedInteractions(scene,d) {
  const byId = new Map(scene.bodies.map(b=>[b.id,b]))
  for (const c of d.contacts??[]) {
    const item = {id:c.id,kind:'touch',start:c.start,end:c.start+(c.fadeIn??5)+Math.max(1,c.hold??18)+(c.fadeOut??5),
      actor:c.actor,hand:c.hand,target:c.target,partner:c.actorTarget??false,socket:c.actorTarget?c.targetHand:c.socket}
    if (!item.partner && !byId.get(c.target)?.anchors.some(a=>a.id===item.socket)) scene.warnings.push('Unresolved contact '+c.id)
    scene.interactions.push(item)
  }
  for (const h of d.handoffs??[]) {
    const b = byId.get(h.prop)
    check(b,'Missing handoff prop '+h.prop)
    const item = {id:h.id,kind:'handoff',body:b.id,start:h.carryStart??0,tick:h.frame,
      end:h.carryEnd==null || h.carryEnd<0?scene.duration:h.carryEnd,approach:h.approach,release:h.release,
      tolerance:h.tolerance??.015,worldTarget:h.fixedPoint?unityPoint(h.worldPoint):null,
      missOnPurpose:h.missOnPurpose??false,followHolderRotation:h.followHolderRotation??false}
    for (const role of ['giver','receiver']) {
      const named = h[role+'PalmSocket'], local = role==='receiver' && h.separateGrips?h.receiverGripLocal:h.gripLocal
      const a = {id:h.id+'/'+role,kind:'grip',origin:'director/handoffs/'+h.id,local:unityPoint(local??zero),
        normal:normal(unityPoint(h[role+'GripNormal']??zero))}
      const socket = named && b.anchors.find(s=>s.id===named)
      if (!socket) {
        if (named) scene.warnings.push('Missing palm socket '+named+' on '+b.id+'; raw grip fallback')
        b.anchors.push(a)
      }
      item[role] = {actor:h[role],hand:h[role+'Hand'],anchor:socket?.id??a.id,rawLocal:a.local,
        thumb:h[role+'ThumbSocket']||null,index:h[role+'IndexSocket']||null}
    }
    scene.interactions.push(item)
  }
}

export async function director(scene,doc,stage,readMesh,catalog={}) {
  check(Array.isArray(doc.props) && Number.isInteger(doc.fps) && doc.fps>0 && doc.duration>0,'Expected .director')
  scene.fps=doc.fps
  scene.duration=doc.duration
  scene.cast=(doc.actors??[]).map(a=>({id:a.id,name:a.name,initial:unityPoint(a.position??zero),yaw:-(a.yaw??0)*rad}))
  const declared = new Map()
  if (stage) {
    check(stage.format==='zaojing/director-stage@1' && stage.objects.length===doc.props.length,'Incompatible stage')
    scene.worldId=stage.worldId
    unique(stage.objects,'stage')
    for (const s of stage.objects) declared.set(s.id,s)
    scene.markers=stage.markers.map(m=>({id:m.id,tags:m.tags,position:unityPoint(m.position)}))
    for (const id of stage.missing) scene.warnings.push('Missing declared obstacle '+id)
  }
  for (const [i,p] of doc.props.entries()) {
    const track=trackFor(p,scene), initial=atTick(track,0), asset=p.asset??''
    const geometry=asset.startsWith('glb:')?asset.slice(4):null
    const mesh=geometry!==null?await readMesh(geometry):null
    const content=Object.hasOwn(catalog,asset)?catalog[asset]:null
    const sockets=new Map((mesh?.sockets??content?.anchors??[]).map(a=>[a.id,a]))
    for(const [j,a] of (p.sockets??[]).entries()) sockets.set(a.id,{
      id:a.id,kind:a.join?'join':'contact',origin:'director/props/'+i+'/sockets/'+j,
      local:unityPoint(a.position),normal:normal(unityPoint(a.forward??zero))
    })
    const physics=p.physics?.enabled?p.physics:null
    const body={id:p.id,name:p.name,kind:'prop',source:{path:'/props/'+i,asset},geometry,...initial,
      collision:p.walkSurface?'floor':stage?'none':'solid',anchors:[...sockets.values()],proxies:[],
      finishes:(p.finishes??[]).map(f=>({slot:f.slot,roughness:f.roughness,metallic:f.metallic,tint:f.tint})),
      mass:physics?.mass??null,track}
    if (physics) {
      const [x,y,z]=vector(physics.angularVelocity??zero)
      body.physics={start:physics.start,end:physics.end,velocity:unityPoint(physics.velocity??zero),
        angularVelocity:[x,-y,-z],groundY:physics.groundY,sphere:!!physics.sphere}
    }
    if (!mesh && !content) scene.warnings.push('No mesh or catalog for '+p.id+' ('+asset+')')
    if (p.terrainFollow) scene.warnings.push('Needs evaluated terrain pose '+p.id)
    if (p.cloth?.enabled && p.clothBake?.packed) scene.warnings.push('Unsimulated cloth rest geometry '+p.id)
    if (stage) {
      const ref=declared.get(p.id)
      check(ref && ref.asset===asset && !track.keys.length && !track.bake && !p.terrainFollow &&
        ref.walkSurface===p.walkSurface && JSON.stringify(key(ref))===JSON.stringify(track.base),'Stale stage '+p.id)
    } else if (mesh || content?.bounds) {
      const {min,max}=mesh??content.bounds
      body.proxies.push({kind:physics?.sphere?'sphere':'box',origin:mesh?'local-bounds':'catalog',
        local:min.map((v,i)=>(max[i]+v)/2),size:min.map((v,i)=>max[i]-v)})
    }
    scene.bodies.push(body)
  }
  if (stage) for (const [i,o] of stage.obstacles.entries()) {
    const body=scene.bodies.find(b=>b.id===o.id)
    check(body,'Orphan stage obstacle '+o.id)
    body.collision='solid'
    body.proxies.push({kind:o.round?'cylinder':'box',origin:'stage/obstacles/'+i,
      position:unityPoint(o.center),size:vector(o.size),rotation:new Quaternion().setFromAxisAngle({x:0,y:1,z:0},-o.yaw*rad).toArray()})
  }
  directedInteractions(scene,doc)
  scene.events.sort((a,b)=>a.tick-b.tick)
}
