// 工作台场次参数与物理后端分离。旧工程只含前两场，打开时保留原系点。
import { createSystem } from './index.mjs'
import { blank,populate,sample,settings } from './takes.mjs'
import { demo as layers } from './self/demo.mjs'
import { demo as lift } from './couple/demo.mjs'
import { createContacts } from './self/index.mjs'
import { skinActor,glovePin,measureSkin } from './skin/index.mjs'

export const presets=[
  {type:'panel',key:'sweep',label:'手掌最远横坐标',unit:'m',min:0.06,max:0.24},
  {type:'line',key:'reach',label:'牵绳最远半间距',unit:'m',min:0.70,max:0.812},
  {type:'layers',key:'rise',label:'横绳抬高',unit:'m',min:0,max:0.26},
  {type:'lift',key:'mass',label:'道具质量',unit:'kg',min:0.08,max:0.6}
]
export function project() {
  const doc=populate(blank())
  doc.shots[1].gloveClearance=0.0001
  doc.shots.push({type:'layers',frames:layers().frames.length,rise:0.21,enabled:true},
    {type:'lift',frames:lift().frames.length,mass:0.21,enabled:true,gloveClearance:0.0001})
  return doc
}

export function validate(doc) {
  const original=project().shots
  if (doc?.fps!==30 || !Array.isArray(doc.shots) || ![0,2,4].includes(doc.shots.length)) throw Error('请选择本工作台的 30 fps 工程')
  doc.shots.forEach((s,i)=>{
    const {type,key,min,max}=presets[i]
    if (s.type!==type || s.frames!==original[i].frames || !Number.isFinite(s[key]) || s[key]<min || s[key]>max ||
        (i===0 && !(Number.isFinite(s.damping)&&s.damping>=0)) ||
        (i===1 && !(Number.isFinite(s.sag)&&s.sag>=0)) ||
        (s.gloveClearance!=null && !(Number.isFinite(s.gloveClearance)&&s.gloveClearance>=0)) ||
        (i>=2 && typeof s.enabled!=='boolean')) throw Error('请检查第 '+(i+1)+' 场的参数')
  })
  return doc
}

function bindGloves(config,frames,clearance) {
  for (const m of config.items) for (const pin of m.pins??[]) {
    if (m.kind!=='rope' || !pin.actor) continue
    const joint=pin.joint
    pin.joint=joint+'GlovePin'
    for (const f of frames) {
      const a=f.actors.find(a=>a.id===pin.actor)
      a.joints[pin.joint]=glovePin(a,joint,m.radius,clearance)
    }
  }
}

export function prepare(shot) {
  let config,frames,camera
  if (shot.type==='layers') {
    ;({config,frames}=layers())
    config.selfCollision=shot.enabled
    for (const f of frames) f.bodies[0].position[1]*=shot.rise/0.21
    camera={target:[0,0.87,0],az:0.32,el:0.25,arc:-0.83,rise:0.28,scale:186}
  } else if (shot.type==='lift') {
    ;({config,frames}=lift())
    config.coupling.enabled=shot.enabled
    config.coupling.bodies[0].mass=shot.mass
  } else {
    config=settings(shot)
    frames=Array.from({length:shot.frames},(_,k)=>sample(shot,k))
  }
  if (shot.gloveClearance!=null) bindGloves(config,frames,shot.gloveClearance)
  return {config,frames,camera}
}

export function rehearsal(shot) {
  const {config,frames:source,camera}=prepare(shot)
  const track={shot,config,camera,fps:30,frames:[]},system=createSystem(config)
  // 关闭投影也保留相同的窄相读数，便于看清穿入基线。
  const audit=shot.type==='layers' && !shot.enabled ? createContacts(config.items) : null
  function append() {
    const frame=source[track.frames.length]
    const {channels:{cloth},bodies=[]}=system.step(frame)
    const {items,...stats}=cloth
    if (audit) stats.selfCollision=audit.measure(items.map((m,i)=>({
      id:m.id,x:m.vertices,radius:m.radius,faces:m.kind==='cloth'?m.triangles:
        m.vertices.slice(1).map((_,j)=>[j,j+1]),kind:m.kind
    })))
    const record={frame,bodies,...stats,items:items.map(({id,vertices,metrics})=>({id,vertices,metrics}))}
    track.frames.push(record)
    return record
  }
  return {track,append,system}
}

// 按需读取帧末实际蒙皮。位姿和三角形与显示共用，不从碰撞胶囊间距推断。
export function surfaces(track,index,meshes=new Map()) {
  const {frame,items}=track.frames[index], readings=[]
  for (const a of frame.actors) {
    if (!meshes.has(a.id)) meshes.set(a.id,skinActor(a))
    for (let i=0;i<items.length;i++) {
      const item={...track.config.items[i],...items[i]}
      const r=measureSkin(meshes.get(a.id),item)
      readings.push({actor:a.id,id:item.id,minDistance:r.minDistance,minClearance:r.minClearance,
        intersectingFaces:r.intersectingFaces,insideFaces:r.insideFaces,nearest:r.nearest,
        materials:Object.fromEntries(Object.entries(r.materials).filter(([,v])=>v.minDistance<0.01)
          .map(([name,v])=>[name,{minDistance:v.minDistance,intersectingFaces:v.intersectingFaces,insideFaces:v.insideFaces}]))})
    }
  }
  return readings
}
