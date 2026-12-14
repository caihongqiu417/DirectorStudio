import {add,axisAngle,sub,cross,dist,dot,mul,rotate,unit,len} from '../../../actors/math.mjs'
import {adjustWalk} from '../edit.mjs'
import {rotatedLegs} from '../legs.mjs'
import {lateralAxis} from '../portguard/index.mjs'
import {footPath,supported} from '../step/path.mjs'

const get=(t,id)=>t.actors.find(a=>a.id===id)
const chain=(j,side)=>['Thigh','Shin','Foot'].map(p=>j[side+p])
const rad=Math.PI/180

// The hip-to-ankle line is the axis of the constant-length knee circle.
export function pivot(j,side,degrees){
  const [hip,knee,ankle]=chain(j,side)
  const axis=unit(sub(ankle,hip))
  return add(hip,rotate(axisAngle(axis,degrees*rad),sub(knee,hip)))
}

export function approach(source,{id,axis},baseline){
  const {side}=baseline.stats
  const hit=baseline.contacts.find(c=>c.side===side&&c.part==='Shin')
  if(!hit)return
  const lateral=axis??lateralAxis(source,id)
  if(!lateral||lateral.length!==3||!lateral.every(Number.isFinite)||lateral[1]!==0||len(lateral)<1e-6)
    throw Error('需要有效水平轴')
  const {tick}=hit
  const j=get(source.frames[tick],id).joints
  const [hip,knee,ankle]=chain(j,side)
  const projection=dot(unit(lateral),sub(baseline.centers[tick],knee))
  if(Math.abs(projection)<.01)return
  const towards=mul(unit(lateral),Math.sign(projection))
  const tangent=cross(unit(sub(ankle,hip)),sub(knee,hip))
  if(Math.abs(dot(tangent,towards))<.015)return
  const sign=-Math.sign(dot(tangent,towards))
  return {id,side,tick,towards,sign}
}

export function turn(source,plan,{moveMM,degrees,toe=0,width=.25,delay=1/24}){
  const {id,side,tick,towards,sign}=plan
  if(![moveMM,degrees,toe,width,delay].every(Number.isFinite)||moveMM<0||moveMM>50||Math.abs(toe)>6||
    degrees<0||degrees>35||width<.15||width>.4||Math.abs(delay)>.1)throw Error('试摆尺寸超出范围')
  const offset=mul(towards,moveMM/1000)
  let project=moveMM?adjustWalk(source,{id,value:offset}):structuredClone(source)
  const peak=tick+Math.round(delay*project.fps)
  const radius=Math.max(2,Math.round(width*project.fps))
  if(peak-radius<0||peak+radius>=project.frames.length)throw Error('没有完整的转膝和收势区间')
  let maxShift=0,maxSpeed=0,lengthError=0,prev=[0,0,0]
  for(let i=peak-radius+1;i<=peak+radius;i++){
    const actor=get(project.frames[i],id),j=actor.joints
    const [hip,knee,ankle]=chain(j,side)
    const w=.5+.5*Math.cos(Math.PI*(i-peak)/radius)
    const next=w?pivot(j,side,sign*degrees*w):knee
    const delta=sub(next,knee)
    lengthError=Math.max(lengthError,Math.abs(dist(next,hip)-dist(knee,hip)),Math.abs(dist(next,ankle)-dist(knee,ankle)))
    maxShift=Math.max(maxShift,len(delta))
    maxSpeed=Math.max(maxSpeed,dist(prev,delta)*project.fps)
    prev=delta
    if(!w)continue
    const joints={...j,[side+'Shin']:next}
    const rotations=rotatedLegs(actor,joints)
    for(const key of [side+'Thigh',side+'Shin'])actor.rotations[key]=rotations[key]
    actor.joints=joints
  }
  if(lengthError>1e-6||maxShift>.14||maxSpeed>1)throw Error('膝盖转动超出位移或速度限制')
  let toeTurn=0
  if(toe){
    const t=tick+Math.round(project.fps*.125)
    if(t>=project.frames.length||supported(project.metadata.grade.supports,t,side))throw Error('不能转动承重脚')
    const j=get(project.frames[t],id).joints
    const forward=sub(j[side+'Toes'],j[side+'Foot'])
    toeTurn=-Math.sign(dot(towards,cross([0,1,0],forward)))*toe
    // One event, so its relative weight is one. No velocity or impulse edits.
    const event={side,t,yaw:toeTurn*rad,start:-1,shift:[0,0,0]}
    const result=footPath(project,{id},[event],{turn:1,seconds:.21})
    if(!result.edits.length)throw Error('没有可用的摆动脚区间')
    project=result.project
  }
  delete project.metadata.walkChoices
  return {project,geometry:{offset,side,peak,radius,degrees:sign*degrees,toeTurn,
    shiftMM:maxShift*1000,speed:maxSpeed,lengthErrorMM:lengthError*1000}}
}
