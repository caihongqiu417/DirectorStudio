import {Quaternion,Vector3} from 'three'

const need=(x,m)=>{if(!x)throw Error(m)}
const point=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)
const vector=v=>new Vector3(...v)
const unit=q=>new Quaternion(...q).normalize()
const turn=(from,to)=>new Quaternion().setFromUnitVectors(from.clone().normalize(),to.clone().normalize())
const rotate=(q,delta)=>unit(q).premultiply(delta).normalize().toArray()
const angle=q=>2*Math.acos(Math.min(1,Math.abs(q.w)))*180/Math.PI
const valid=q=>Array.isArray(q)&&q.length===4&&q.every(Number.isFinite)&&Math.abs(Math.hypot(...q)-1)<.0001

// World metres, right handed, quaternion order xyzw. Transport the original
// elbow plane by the shortest change in shoulder-to-wrist direction.
export function steer(input,delta){
  const {upper,lower,hand}=input
  need(point(delta)&&[upper,lower,hand].every(j=>point(j?.p)&&valid(j.q)),'缺少完整肩肘腕或世界旋转')
  const a=vector(upper.p),b=vector(lower.p),c=vector(hand.p)
  const r=a.distanceTo(b),s=b.distanceTo(c),d=c.clone().add(vector(delta))
  const ac=c.clone().sub(a),ad=d.clone().sub(a),length=ad.length()
  need(Math.min(r,s,ac.length(),length)>1e-6,'退化的手臂骨段')
  if(Math.hypot(...delta)<1e-10)return {pose:structuredClone(input),degrees:[0,0,0],elbowMM:0}
  need(length>=Math.abs(r-s)&&length<=r+s,'目标超出原有臂展')
  const axis=ac.normalize(),next=ad.normalize()
  need(axis.dot(next)>-1+1e-8,'反向共线，无法判定肘弯方向')
  const off=b.clone().sub(a)
  off.addScaledVector(axis,-off.dot(axis))
  need(off.length()>1e-7,'直臂没有可靠的弯曲参考')
  off.normalize().applyQuaternion(turn(axis,next))
  const x=(r*r-s*s+length*length)/(2*length)
  const y=Math.sqrt(Math.max(0,r*r-x*x))
  const e=a.clone().addScaledVector(next,x).addScaledVector(off,y)
  const q1=turn(b.clone().sub(a),e.clone().sub(a)),q2=turn(c.clone().sub(b),d.clone().sub(e))
  const pose={upper:{p:a.toArray(),q:rotate(upper.q,q1)},lower:{p:e.toArray(),q:rotate(lower.q,q2)},
    hand:{p:d.toArray(),q:hand.q.slice()}}
  return {pose,degrees:[angle(q1),angle(q2),0],elbowMM:1000*e.distanceTo(b)}
}

export function armSample(actor,side){
  const result={}
  need(actor?.joints&&['Left','Right'].includes(side),'演员或手别无效')
  for(const [key,part] of [['upper','UpperArm'],['lower','Forearm'],['hand','Hand']]){
    const found=actor.joints.filter(j=>j.name===side+part)
    need(found.length===1,'缺少或重复手臂骨骼')
    const {position:p,rotation:q}=found[0]
    need([p.x,p.y,p.z,q.x,q.y,q.z,q.w].every(Number.isFinite),'关节记录损坏')
    result[key]={p:[-p.x,p.y,p.z],q:[q.x,-q.y,-q.z,q.w]}
  }
  return result
}
export function target(delta){
  need(point(delta),'缺少目标位置增量')
  return [-delta[0],delta[1],delta[2]]
}
