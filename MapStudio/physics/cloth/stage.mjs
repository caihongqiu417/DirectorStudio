// 工作台场次参数与物理后端分离。旧工程只含前两场，打开时保留原系点。
import { createSystem } from './index.mjs'
import { add,sub,mul,norm,mix } from './contact.mjs'
import { blank,populate,sample,settings } from './takes.mjs'
import { demo as layers } from './self/demo.mjs'
import { demo as lift } from './couple/demo.mjs'
import { createContacts } from './self/index.mjs'
import { material } from './material.mjs'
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

// 绑点从掌心移到手背时，首帧不能用整帧把锚点从手内拖出。
 // 在两端之间重排初始垂弧，二分匹配作者给出的绳总长，重新分配每段长度。
function hang(m,frame) {
  const points=m.vertices, last=points.length-1
  function end(k) {
    const pin=m.pins.find(p=>p.index===k)
    return pin?.actor ? frame.actors.find(a=>a.id===pin.actor).joints[pin.joint] : points[k]
  }
  const length=x=>x.slice(1).reduce((s,p,i)=>s+norm(sub(p,x[i])),0)
  const a=end(0), b=end(last), total=length(points)
  if (norm(sub(a,b))>total+1e-9) throw Error('起始系点距离超过原绳长')
  const arc=depth=>points.map((_,i)=>{
    const t=i/last
    return sub(mix(a,b,t),[0,4*t*(1-t)*depth,0])
  })
  let lo=0,hi=total
  for(let i=0;i<48;i++) {
    const mid=(lo+hi)/2
    if (length(arc(mid))<total) lo=mid
    else hi=mid
  }
  m.vertices=arc(hi)
}

function bindGloves(config,frames,clearance) {
  for (const m of config.items) for (const pin of m.pins??[]) {
    if (m.kind!=='rope' || !pin.actor) continue
    const joint=pin.joint
    pin.joint=joint+'GlovePin'
    // 背侧系点只限制端点，失去载荷后相邻绳段仍可向指节折回。
    // 用系点法线向内偏置掌垫半厚度，沿前臂延伸到指端形成随动胶囊。
    const radius=0.023, jointA=pin.joint+'Base',jointB=pin.joint+'Tip'
    const id=pin.actor+'/'+pin.joint
    const elbow=joint.replace(/Hand$/,'Forearm'), wrist=pin.joint+'Wrist'
    if (!config.colliders.some(c=>c.id===id)) config.colliders.push(
      {id,actor:pin.actor,jointA,jointB,radius},
      {id:id+'/sleeve',actor:pin.actor,jointA:elbow,jointB:wrist,radius:0.052})
    for (const f of frames) {
      const a=f.actors.find(a=>a.id===pin.actor)
      const skin=glovePin(a,joint,0,0), point=glovePin(a,joint,m.radius,clearance)
      const normal=sub(point,skin), axis=sub(a.joints[joint],a.joints[elbow])
      a.joints[wrist]=sub(a.joints[joint],mul(axis,0.064/norm(axis)))
      a.joints[pin.joint]=point
      a.joints[jointA]=sub(skin,mul(normal,radius/norm(normal)))
      a.joints[jointB]=add(a.joints[jointA],mul(axis,0.094/norm(axis)))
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
  if (shot.gloveClearance!=null) {
    bindGloves(config,frames,shot.gloveClearance)
    for (const m of config.items) if (m.kind==='rope') hang(m,frames[0])
  }
  return {config,frames,camera}
}

export function rehearsal(shot) {
  const {config,frames:source,camera}=prepare(shot)
  const track={shot,config,camera,fps:30,frames:[]},system=createSystem(config)
  // 关闭投影也保留相同的窄相读数，便于看清穿入基线。
  const audit=shot.type==='layers' && !shot.enabled ? createContacts(config.items) : null
  const observers=audit && config.items.map(material)
  function append() {
    const frame=source[track.frames.length]
    const {channels:{cloth},bodies=[]}=system.step(frame)
    const {items,...stats}=cloth
    if (audit) {
      observers.forEach((m,i)=>{m.x=items[i].vertices})
      stats.selfCollision=audit.measure(observers)
    }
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
