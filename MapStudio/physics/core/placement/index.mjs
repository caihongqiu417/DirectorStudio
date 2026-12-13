import {analyzeTrack} from '../../actors/contacts.mjs'
import {add,sub,axisAngle,compose,rotate,mix} from '../../actors/math.mjs'

const valid=(p,n=3)=>Array.isArray(p)&&p.length===n&&p.every(Number.isFinite)
const check=(ok,message)=>{if(!ok)throw new TypeError(message)}
const map=(obj,fn)=>Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,fn(v)]))

function pivot(a){
  const j=a.joints??{}
  if(valid(j.Pelvis))return j.Pelvis
  if(valid(j.LeftThigh)&&valid(j.RightThigh))return mix(j.LeftThigh,j.RightThigh,.5)
  return [a.hands?.left?.palm,a.hands?.right?.palm,j.LeftPalm,j.RightPalm,
    j.LeftHand,j.RightHand,a.position,a.root?.position].find(p=>valid(p))
}

function transform(origin,offset,yaw){
  const q=axisAngle([0,1,0],yaw)
  const vector=v=>{
    if(v==null)return v
    check(valid(v),'方向应为三个有限数字')
    return yaw?rotate(q,v):v.slice()
  }
  const point=p=>{
    if(p==null)return p
    check(valid(p),'位置应为三个有限数字')
    return add(yaw?add(origin,vector(sub(p,origin))):p,offset)
  }
  const orientation=r=>{
    if(r==null)return r
    check(valid(r,4)&&Math.hypot(...r)>1e-10,'旋转需要有效的 xyzw 四元数')
    if(!yaw)return r.slice()
    const w=compose(q,r),n=Math.hypot(...w)
    return w.map(x=>x/n)
  }
  function pose(obj){
    const out={...obj}
    for(const k of ['position','palm','wrist','elbow'])if(obj[k]!=null)out[k]=point(obj[k])
    for(const k of ['normal','forward','up','velocity','angularVelocity'])if(obj[k]!=null)out[k]=vector(obj[k])
    for(const k of ['rotation','forearmRotation'])if(obj[k]!=null)out[k]=orientation(obj[k])
    return out
  }
  function hand(h){
    if(h==null)return h
    const out=pose(h)
    if(h.pads)out.pads=map(h.pads,point)
    if(h.fingers)out.fingers=map(h.fingers,chain=>chain?.map(point)??chain)
    return out
  }
  const actor=a=>{
    const out=pose(a)
    if(a.root)out.root=pose(a.root)
    if(a.joints)out.joints=map(a.joints,point)
    if(a.rotations)out.rotations=map(a.rotations,orientation)
    if(a.hands)out.hands=map(a.hands,hand)
    return out
  }
  return {actor,vector}
}

// Re-analyze each uninterrupted appearance in work-frame coordinates.
// An old foot or seat contact must never pull a relocated actor back.
function updateSupports(project,id,poses,diagnostics){
  const solver=project.systems?.actors
  if(!solver)return
  const tracks=solver.tracks??{}
  const old=Object.hasOwn(tracks,id)?tracks[id]:{}
  const rig={...solver.rig,...old.rig}
  const contacts=[],before=old.contacts??[]
  const floor=solver.floor===undefined?0:solver.floor
  const surfaces=(solver.surfaces??[]).filter(s=>{
    // Supports are reference boxes recorded at capture. Keep intentional
    // height edits, but never bind a new actor to a stale horizontal pose.
    const changed=b=>b?.id===s.id&&b.position&&(
      Math.hypot(b.position[0]-s.position[0],b.position[2]-s.position[2])>1e-5||
      b.rotation&&Math.abs(b.rotation.reduce((n,x,i)=>n+x*(s.rotation??[0,0,0,1])[i],0))<1-1e-7)
    const scene=project.systems.scene
    const owner=s.sourceBody??s.id
    const moving=project.dynamicIds?.includes(owner)||
      project.systems.rigid?.bodies?.some(b=>b.id===owner&&(b.mode==='dynamic'||b.mode==='kinematic'||changed(b)))||
      project.bodies?.some(changed)||project.frames.some(f=>f.bodies?.some(changed))||
      scene?.scene?.bodies?.some(b=>b.id===s.id&&(
        b.track?.keys?.length||b.track?.bake||(!scene.liveIds?.includes(s.id)&&changed(b))))
    if(moving)diagnostics.push('跳过已有运动或与采样位置不符的支撑面 '+s.id+'，请按当前轨道重新绑定')
    return !moving
  })
  for(let t=0;t<poses.length;){
    if(!poses[t]){t++;continue}
    const firstTick=t,pts=[]
    while(t<poses.length&&poses[t])pts.push(poses[t++].joints??{})
    // A missing toe is not a zero-valued world-space toe.
    for(const side of ['Left','Right']){
      const toe=side+'Toes'
      if(pts.some(j=>!j[toe])&&pts.some(j=>j[toe])){
        for(let i=0;i<pts.length;i++)pts[i]={...pts[i],[toe]:undefined}
      }
    }
    contacts.push(...analyzeTrack(pts,{fps:project.fps,firstTick,floor,surfaces,rig}).contacts)
  }
  solver.tracks={...tracks,[id]:{...old,contacts:structuredClone(contacts)}}
  const count=items=>items.filter(c=>c.kind!=='foot').length
  if(count(contacts)!==count(before))diagnostics.push('重新检查手和身体支撑，原有 '+count(before)+' 段，换位后 '+count(contacts)+' 段')
}

export function reblock(source,{id,offset=[0,0,0],yaw=0}={}){
  check(source?.format==='cine/take@1'&&Array.isArray(source.frames)&&source.frames.length&&
    Number.isFinite(source.fps)&&source.fps>0,'需要有动作帧的镜头工程')
  check(typeof id==='string'&&id.trim(),'需要演员编号')
  check(valid(offset)&&Number.isFinite(yaw),'偏移量需要三个有限米数，朝向需为弧度')
  const project=structuredClone(source),diagnostics=[]
  const poses=project.frames.map((f,i)=>{
    const rows=f.actors?.filter(a=>a.id===id)??[]
    check(rows.length<=1,'第 '+i+' 帧演员编号重复 '+id)
    return rows[0]
  })
  const first=poses.find(Boolean)
  check(first,'没有找到演员 '+id)
  if(!yaw&&offset.every(x=>x===0))return {project,diagnostics}
  const origin=pivot(first)
  check(origin||!yaw,'演员首帧缺少骨盆或掌心，无法确定转身中心')
  const action=transform(origin,offset,yaw)
  let dropped=0
  project.frames=project.frames.map((f,t)=>{
    let frame=f
    if(poses[t]){
      poses[t]=action.actor(poses[t])
      frame={...f,actors:f.actors.map(a=>a.id===id?poses[t]:a)}
    }
    const data=f.channels?.grasp
    if(data){
      const clean={...data}
      for(const k of ['constraints','owners','contacts','wrists','diagnostics','freeHandTargets']){
        if(!Array.isArray(data[k]))continue
        clean[k]=data[k].filter(c=>c.actorId!==id)
        dropped+=data[k].length-clean[k].length
      }
      if(Array.isArray(clean.owners))clean.owners=clean.owners.map(o=>
        Array.isArray(o.support)?{...o,support:o.support.filter(s=>s.actorId!==id)}:o)
      frame={...frame,channels:{...f.channels,grasp:clean}}
    }
    return frame
  })
  if(dropped)diagnostics.push('已清除该演员的旧握持结果 '+dropped+' 条，请按新位置重新判断接触')
  const grasp=project.systems?.grasp
  if(grasp?.freeHandOffsets?.some(x=>x.actorId===id)){
    grasp.freeHandOffsets=grasp.freeHandOffsets.filter(x=>x.actorId!==id)
    diagnostics.push('已移除该演员原走位的手部避让修正，需要重算')
  }
  const env=project.systems?.environment
  if(yaw&&env?.probes)env.probes=env.probes.map(p=>
    p.actor===id&&p.offset?{...p,offset:action.vector(p.offset)}:p)
  updateSupports(project,id,poses,diagnostics)
  return {project,diagnostics}
}
