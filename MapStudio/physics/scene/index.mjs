import { resolvedProxy } from './proxy.mjs'
export { unityLayout, bindHost } from './hosts.mjs'
import { Vector3, Quaternion } from 'three'
import { atTick } from './director.mjs'
import { check, unique, vector, normal, pose, worldPoint, worldNormal } from './space.mjs'
import { digest } from './load.mjs'
export { loadScene } from './load.mjs'
export { surfaceQuery } from './mesh.mjs'
export { hostPose, worldPoint, worldNormal } from './space.mjs'

export function makeLayer(scene, edits=[]) {
  const layer=structuredClone({format:'cine/scene-edits@1',base:scene.revision,edits})
  validate(scene,layer)
  return layer
}
function fields(value, allowed) {
  check(value && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).every(k=>allowed.includes(k)),'Unsupported edit field')
}
function validate(scene,layer) {
  check(layer?.format==='cine/scene-edits@1' && layer.base===scene.revision && Array.isArray(layer.edits),'Stale or invalid layer')
  unique(layer.edits,'edit')
  const ids=new Set(scene.bodies.map(b=>b.id))
  for (const e of layer.edits) {
    fields(e,['id','anchors','material','proxies','mass','collision'])
    check(ids.has(e.id),'No such body '+e.id)
    if ('mass' in e) check(Number.isFinite(e.mass)&&e.mass>0,'Invalid mass')
    if ('collision' in e) check(['none','floor','solid'].includes(e.collision),'Invalid collision')
    if ('material' in e) {
      fields(e.material,['friction','restitution','name'])
      for (const k of ['friction','restitution']) if (k in e.material)
        check(Number.isFinite(e.material[k]) && e.material[k]>=0 && (k!=='restitution'||e.material[k]<=1),'Invalid '+k)
      if ('name' in e.material) check(typeof e.material.name==='string','Invalid name')
    }
    if ('anchors' in e) {
      unique(e.anchors,'edited anchor')
      for (const a of e.anchors) {
        fields(a,['id','local','normal','kind'])
        vector(a.local)
        if (a.normal!=null) check(normal(a.normal),'Zero normal')
        if (a.kind) check(['join','grip','contact','support'].includes(a.kind),'Invalid anchor kind')
      }
    }
    if ('proxies' in e) for (const p of e.proxies) {
      fields(p,['kind','size','local'])
      check(['box','sphere'].includes(p.kind) && vector(p.size).every(x=>x>0),'Invalid proxy')
      vector(p.local)
    }
  }
}

function evaluate(scene,tick,edits,live) {
  check(Number.isSafeInteger(tick) && tick>=0 && (scene.duration==null || tick<scene.duration),'Tick outside work')
  unique(live,'live body')
  const driven=new Map(live.map(b=>[b.id,b]))
  const bodies=scene.bodies.map(b=>{
    const e=edits.get(b.id)??{}, override=driven.get(b.id)
    const t=b.track?atTick(b.track,tick):{...pose(b.position,b.rotation,b.scale),poseSource:'placement'}
    if (override) {
      Object.assign(t,pose(override.position,override.rotation,override.scale??t.scale),{poseSource:'host'})
      delete t.poseIndex
    }
    const anchors=new Map(b.anchors.map(a=>[a.id,a]))
    for (const a of e.anchors??[]) {
      const prev=anchors.get(a.id)
      anchors.set(a.id,{...prev,id:a.id,local:vector(a.local),normal:'normal' in a?normal(a.normal):prev?.normal??null,
        kind:a.kind??prev?.kind??'contact',origin:'overlay'})
    }
    const proxies=e.proxies?.map((p,i)=>({...p,local:vector(p.local),size:vector(p.size),origin:'overlay',id:b.id+'/proxy/'+i}))??b.proxies
    const collision=e.collision??b.collision
    return {id:b.id,...t,geometry:b.geometry,collision,mass:e.mass??b.mass,
      material:e.material?{...b.material,...e.material,origin:'overlay'}:b.material,
      surfaces:b.surfaces.map(s=>({...s,role:collision})),
      proxies:collision==='none'?[]:proxies.map(p=>resolvedProxy(p,t,b)),
      anchors:[...anchors.values()].map(a=>({...a,position:worldPoint(t,a.local),worldNormal:worldNormal(t,a.normal)}))}
  })
  const active=scene.interactions.filter(c=>tick>=c.start && (c.end==null || tick<c.end))
  return structuredClone({tick,time:tick/scene.fps,bodies,events:scene.events.filter(e=>e.tick===tick),
    channels:{scene:{revision:scene.revision,markers:scene.markers,interactions:active}}})
}

export function sampleScene(scene,tick=0,layer=makeLayer(scene),live=[]) {
  validate(scene,layer)
  return evaluate(scene,tick,new Map(layer.edits.map(e=>[e.id,e])),live)
}

// An explicit conversion to the primitive subset accepted by ../rigid.
// Never silently replace a floor mesh or cylinder with a bounding box.
export function rigidInputs(sample) {
  const bodies=[],skipped=[]
  for (const b of sample.bodies) {
    if (b.collision==='none') continue
    if (!b.proxies.length || b.proxies.some(p=>!['box','sphere'].includes(p.kind)||p.size.some(x=>x<=0))) {
      skipped.push({id:b.id,reason:b.proxies.length?'unsupported shape':'no primitive'}); continue
    }
    const inverse=new Quaternion(...b.rotation).invert()
    const shapes=b.proxies.map(p=>({type:p.kind,size:p.size,radius:p.radius,
      offset:new Vector3(...p.position).sub(new Vector3(...b.position)).applyQuaternion(inverse).toArray(),
      rotation:inverse.clone().multiply(new Quaternion(...p.rotation)).toArray()}))
    bodies.push({id:b.id,position:b.position,rotation:b.rotation,shapes,mode:b.poseSource==='placement'?'static':'kinematic',
      mass:b.mass,friction:b.material.friction,restitution:b.material.restitution})
  }
  return structuredClone({bodies,skipped})
}

export function createSystem({scene,layer=makeLayer(scene),liveIds=[]}) {
  validate(scene,layer)
  const owned=structuredClone(layer), edits=new Map(owned.edits.map(e=>[e.id,e])), live=new Set(liveIds)
  const key=digest(JSON.stringify([owned,scene.fps,[...live].sort()]))
  let tick=null
  return {
    step(frame) {
      const result=evaluate(scene,frame.tick,edits,(frame.bodies??[]).filter(b=>live.has(b.id)))
      tick=frame.tick
      return {bodies:result.bodies,events:result.events,channels:result.channels}
    },
    snapshot(){return {key,tick}},
    restore(state){
      check(state?.key===key && (state.tick===null || Number.isSafeInteger(state.tick) && state.tick>=0 &&
        (scene.duration==null || state.tick<scene.duration)),'Invalid scene checkpoint')
      tick=state.tick
    }
  }
}

export { sceneJSON, replay } from './replay.mjs'
export { suggestAnchor, firstSurface } from './mesh.mjs'
