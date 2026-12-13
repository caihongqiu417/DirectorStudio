// The performer is authored and the prop is simulated. A measured piece
// has a single constant collider size and an independent frame trajectory.
import {rotate} from '../../../rigid/math.mjs'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const vec=(a,n=3)=>Array.isArray(a)&&a.length===n&&a.every(Number.isFinite)
// Remove only the tracks owned by the previous preview. place() rebuilds
// the rigid configuration from the original performer and prop.
export function clearParts(take){
  const drive=take.metadata?.surfaceDrive
  if(!drive)return
  const old=new Set(drive.shapes.map(s=>s.id))
  for(const f of take.frames)f.bodies=f.bodies.filter(b=>!old.has(b.id))
  delete take.metadata.surfaceDrive
}
export function bindParts(take,parts,{margin=.0015,hz=240}={}){
  const {frames,fps}=take
  const rigid=take.systems.rigid
  check(rigid&&parts?.format==='cine/parts@1'&&fps===parts.fps&&frames.length===parts.frames&&
    parts.actor&&parts.segments?.length,'碰撞形状与镜头不匹配')
  check(Number.isFinite(margin)&&margin>=0&&margin<=.02&&Number.isInteger(hz)&&hz>=fps&&hz<=1200,'请检查外扩量和求解频率')
  const set=new Set()
  const occupied=new Set([...rigid.bodies,...rigid.proxies??[]].map(b=>b.id))
  const geometry=[]
  const prop=take.native?.kind==='contact'?rigid.bodies.find(b=>b.id===take.native.id):null
  let colliders=0
  for(const {joint,anchor,pieces} of parts.segments){
    check(joint&&!set.has(joint)&&anchor?.length===frames.length&&pieces?.length,'部位缺失或重复')
    set.add(joint)
    for(const [t,frame] of frames.entries()){
      const pose=frame.actors.find(a=>a.id===parts.actor)?.joints?.[joint]
      check(vec(anchor[t])&&vec(pose)&&Math.hypot(...pose.map((x,k)=>x-anchor[t][k]))<1e-5,
        '表演版本已改变，请重新采集 '+joint+' 第 '+t+' 帧')
    }
    for(const [i,p] of pieces.entries()){
      const id=JSON.stringify(['part',parts.actor,joint,i])
      check(!occupied.has(id)&&geometry.length<512,'碰撞体编号重复或数量过多')
      occupied.add(id)
      check(vec(p.size)&&p.size.every(x=>x>0)&&p.position?.length===frames.length&&p.rotation?.length===frames.length&&
        p.position.every(a=>vec(a))&&p.rotation.every(q=>vec(q,4)&&Math.abs(Math.hypot(...q)-1)<1e-5),
        '形状不完整或旋转无效')
      if(p.sites){
        check(margin>0&&Array.isArray(p.sites)&&p.sites.length&&p.sites.every(v=>vec(v)),'请检查表面采样点和半径')
        // Native placement starts with a world-axis aligned box. A sampled
        // shoe tip may reach it even when the joint spheres are clear.
        if(prop)for(const site of p.sites){
          const v=rotate(p.rotation[0],site)
          const gaps=v.map((x,k)=>Math.max(0,Math.abs(x+p.position[0][k]-prop.position[k])-prop.shape.size[k]/2))
          check(Math.hypot(...gaps)>margin,'起点与鞋服表面重叠，请先挪开道具')
        }
      }
      colliders+=p.sites?.length??1
      check(colliders<=8192,'表面采样点过多')
      geometry.push({id,joint,p})
    }
  }
  const next=structuredClone(take)
  const cfg=next.systems.rigid
  cfg.hz=hz
  cfg.proxies=(cfg.proxies??[]).filter(p=>p.actor!==parts.actor||(!set.has(p.joint)&&
    !(p.joint.endsWith('Toes')&&set.has(p.joint.slice(0,-4)+'Foot'))))
  for(const {id,p} of geometry){
    const shapes=p.sites?p.sites.map(offset=>({type:'sphere',radius:margin,offset:offset.slice()})):
      [{type:'box',size:p.size.map(x=>x+2*margin)}]
    cfg.bodies.push({id,mode:'kinematic',position:p.position[0].slice(),
      rotation:p.rotation[0].slice(),shapes,friction:.55,restitution:0})
  }
  for(const [t,f] of next.frames.entries()){
    f.bodies??=structuredClone(next.bodies??[])
    for(const {id,p} of geometry)f.bodies.push({id,position:p.position[t].slice(),rotation:p.rotation[t].slice()})
  }
  next.metadata??={}
  next.metadata.surfaceDrive={actor:parts.actor,margin,hz,colliders,shapes:geometry.map(({id,joint})=>({id,joint}))}
  return next
}
export function pieceContact(take,result){
  const pieces=new Map(take.metadata?.surfaceDrive?.shapes.map(s=>[s.id,s.joint]))
  const ids=new Set(take.systems.rigid.bodies.filter(p=>p.mode==='dynamic').map(p=>p.id))
  return (result.channels.rigid?.contacts??[]).flatMap(c=>{
    const [part,target]=pieces.has(c.a)?[c.a,c.b]:[c.b,c.a]
    if(!pieces.has(part)||!ids.has(target)||!(c.impulse>0))return []
    return [{joint:pieces.get(part),target,impulse:c.impulse,step:c.firstSubstep}]
  })
}
