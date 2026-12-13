// The SDK moves only the prop. Body samples remain unmodified.
import {rotate,sub,inv,unit} from '../../../rigid/math.mjs'
const check=(v,msg)=>{if(!v)throw Error(msg)}
const xyz=([x,y,z])=>({x,y,z})
const nativePosition=p=>xyz([-p[0],p[1],p[2]])
const rounded=x=>Math.round(x*1e6)/1e6

export function contactControl(n){
  return {id:n.id,action:'place',label:'摆放 · '+n.spec.name,value:n.active?.offset??[0,0,0],
    note:'沿地面摆放。输入相对初始位置的偏移量。演员按原动作走，接触后推动道具。'}
}

// Compare the original animated joints with the simulated box in its local
// frame. The finite-mass drive may lag behind a fast foot during an impact.
export function animationGap(native,actors,bodies){
  if(native?.kind!=='contact'||!native.active)return null
  const body=bodies.find(b=>b.id===native.id)
  check(body,'没有当前帧的道具')
  const reverse=inv(unit(body.rotation))
  let worst=null
  for(const proxy of native.proxies){
    const joint=actors.find(a=>a.id===proxy.actor)?.joints?.[proxy.joint]
    check(joint,'缺少碰撞球对应的演员关节')
    const point=rotate(reverse,sub(joint,body.position))
    const excess=point.map((x,i)=>Math.abs(x)-native.spec.size[i]/2)
    const gap=Math.hypot(...excess.map(x=>Math.max(0,x)))+Math.min(0,Math.max(...excess))-proxy.radius
    if(!worst||gap<worst.gap){
      const part=proxy.joint.replace(/^(Left|Right)/,'')
      const label=(proxy.joint.startsWith('Left')?'左':'右')+
        ({Foot:'脚',Toes:'脚尖',Hand:'手',Shin:'小腿'}[part]??part)
      worst={gap,joint:proxy.joint,actor:proxy.actor,label}
    }
  }
  return worst
}

export function place(take,offset){
  const n=take.native,{spec,floor}=n
  check(offset?.length===3&&offset.every(Number.isFinite)&&offset[1]===0,'请检查地面上的摆放位置')
  const base=spec.base.map((x,i)=>rounded(x+offset[i]))
  const position=base.map((x,i)=>x+spec.center[i])
  for(const axis of [0,2])check(Math.abs(position[axis]-floor.position[axis])+spec.size[axis]/2<=floor.shape.size[axis]/2,
    '这件道具超出已测地面，请缩短位移。')
  const proxyCenters=take.frames[0].actors.flatMap(a=>n.proxies.filter(p=>p.actor===a.id).map(p=>[a.joints[p.joint],p.radius]))
  for(const [point,radius] of proxyCenters)check(Math.hypot(...point.map((v,i)=>
    Math.max(0,Math.abs(v-position[i])-spec.size[i]/2)))>radius,'起点与演员重叠，请先挪开道具。')
  const body={id:n.id,mode:'dynamic',mass:spec.mass,position,shape:{type:'box',size:spec.size},
    friction:spec.friction,restitution:.03}
  n.active={kind:n.kind,id:n.id,signature:n.signature,start:0,offset:offset.map(rounded),base,spec}
  take.systems.rigid={hz:240,bodies:[floor,body],proxies:n.proxies}
  return take
}

export function contactPose(take,f){
  const n=take.native
  const b=f.bodies.find(o=>o.id===n.id)
  check(b&&b.rotation,'该帧没有道具位置')
  return {id:n.id,tick:f.tick,position:sub(b.position,rotate(b.rotation,n.spec.center)),
    rotation:b.rotation,scale:n.spec.scale}
}

export function appendProp(doc,plan,frames,convert){
  const {spec,base}=plan
  const id=plan.outputId??plan.id
  check(typeof id==='string'&&id&&!doc.props.some(b=>b.id===id)&&spec.asset&&spec.name&&spec.scale.every(x=>Number.isFinite(x)&&x>0)&&
    plan.start===0&&frames.length===doc.duration&&frames.every((f,i)=>f.tick===i&&f.id===plan.id),
    '道具重复、资产缺失或运动轨不完整')
  const out=structuredClone(doc)
  out.props.push({id,name:spec.name,asset:spec.asset,position:nativePosition(base),rotation:xyz([0,0,0]),
    scale:xyz(spec.scale),motion:convert(frames)})
  return out
}

export function recoverOffset(native,item){
  const p=item.position
  return [-p.x,p.y,p.z].map((x,i)=>rounded(x-native.spec.base[i]))
}
