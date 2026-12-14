import {Quaternion} from 'three'
import {add,sub,mul,mix,len,inv,rotate,unit} from '../../../actors/math.mjs'
import {turn} from '../push/turn.mjs'

const links=[['Pelvis','Spine'],['Spine','Chest'],['Chest','Neck'],['Neck','Head']]
for(const side of ['Left','Right'])for(const chain of [
  ['Pelvis',side+'Thigh',side+'Shin',side+'Foot',side+'Toes'],
  ['Chest',side+'UpperArm',side+'Forearm',side+'Hand']]){
  for(let i=1;i<chain.length;i++)links.push([chain[i-1],chain[i]])
}

function interpolate(a,b,alpha){
  if(alpha===0)return structuredClone(a)
  const p=a.joints,q=b.joints
  const joints={Pelvis:mix(p.Pelvis,q.Pelvis,alpha)},rotations={}
  for(const key of Object.keys(a.rotations)){
    const r=new Quaternion(...a.rotations[key]).normalize()
    rotations[key]=r.slerp(new Quaternion(...b.rotations[key]).normalize(),alpha).toArray()
  }
  for(const [parent,key] of links){
    const local=s=>rotate(inv(s.rotations[parent]),sub(s.joints[key],s.joints[parent]))
    const u=local(a),v=local(b)
    const d=mul(unit(mix(u,v,alpha)),len(u)*(1-alpha)+len(v)*alpha)
    joints[key]=add(joints[parent],rotate(rotations[parent],d))
  }
  if(Object.keys(p).some(k=>!joints[k]))throw Error('存在额外关节，无法改动节奏')
  return {...a,joints,rotations}
}

export function paceCurve(length,center,delay,radius){
  if(![length,center,delay,radius].every(Number.isInteger)||delay<1||radius<1||
    center-radius<0||center+radius>=length)throw Error('过渡时间不足')
  const curve=[]
  for(let t=0;t<length;t++){
    const k=(t-center)/radius
    const s=Math.abs(k)<1?t-delay*(1+Math.cos(k*Math.PI))/2:t
    if(t&&(s-curve[t-1]<.35||s-curve[t-1]>1.65))throw Error('步速超限')
    curve.push(s)
  }
  return curve
}

// Only sample the original actor motion. Object poses, events, impulses,
// physical time, material and constraints stay in their authored frame.
export function pace(source,plan,settings,delay){
  const project=structuredClone(source)
  const raw=source.metadata.levelWalk.frames
  if(!raw.every(f=>f.actors.length===1&&f.actors[0].id===plan.id&&
    Object.keys(f.actors[0]).every(k=>['id','joints','rotations'].includes(k))))
    throw Error('仅能重采单人原始关节动作')
  if(!settings.moveMM)throw Error('需要换位并重算支撑')
  const radius=Math.max(Math.ceil(delay*2.5),Math.round(source.fps*.75))
  const curve=paceCurve(raw.length,plan.tick+delay,delay,radius)
  curve.forEach((s,t)=>{
    const k=Math.floor(s)
    project.metadata.levelWalk.frames[t].actors[0]=interpolate(raw[k].actors[0],raw[Math.ceil(s)].actors[0],s-k)
  })
  const result=turn(project,{...plan,tick:plan.tick+delay},settings)
  return {...result,curve}
}
