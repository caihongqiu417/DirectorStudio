import {add,sub,dist,len,flat,unit,dot,ease,mul,rotate,axisAngle} from '../../../actors/math.mjs'
import {segmentGap} from '../recheck/fit/gap.mjs'
import {rotatedLegs} from '../legs.mjs'
import {projectFloor} from '../recheck/fit/case.mjs'

export const sides=['Left','Right']
export const supported=(supports,t,side)=>supports.some(w=>w.side===side&&t>=w.start&&t<=w.end)
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const up=[0,1,0]
function kneeAt(hip,knee,ankle,next){
  const a=dist(hip,knee),b=dist(knee,ankle)
  const d=dist(hip,next),axis=unit(sub(next,hip))
  if(d<1e-6||d> a+b||d<Math.abs(a-b))return
  const project=(v,n)=>sub(v,mul(n,dot(v,n)))
  const pole=project(project(sub(knee,hip),unit(sub(ankle,hip))),axis)
  if(len(pole)<1e-5)return
  const x=(a*a-b*b+d*d)/(2*d)
  return add(add(hip,mul(axis,x)),mul(unit(pole),Math.sqrt(Math.max(0,a*a-x*x))))
}

export function steps(take,{id},boxes){
  const rig=take.systems.actors.tracks[id].rig
  const supports=take.metadata.grade.supports
  const result=[]
  for(const [t,f] of take.frames.entries())for(const side of sides){
    if(supported(supports,t,side))continue
    const j=f.actors.find(a=>a.id===id).joints
    const a=j[side+'Foot'],b=j[side+'Toes'],box=boxes[t]
    const gap=(a,b)=>segmentGap(a,b,rig.heel,rig.toe,box)
    const start=gap(a,b)
    if(start>=-.0001)continue
    const step=d=>gap(add(a,d),add(b,d))
    const gradient=[0,1,2].map(i=>{
      if(i===1)return 0
      const d=[0,0,0]
      d[i]=.0001
      return step(d)-step(mul(d,-1))
    })
    const shift=mul(unit(gradient,[0,0,0]),Math.min(.018,-start+.0005))
    const span=sub(b,a)
    let yaw=0,best=start
    for(let i=1;i<=12&&best<0;i++)for(const sign of [-1,1]){
      const trial=sign*i*Math.PI/180
      const value=gap(a,add(a,rotate(axisAngle(up,trial),span)))
      if(value>best){yaw=trial;best=value}
    }
    result.push({t,side,start,shift,yaw,best})
  }
  return result
}

// Each contact influences only its own swing. Taper to zero at stance.
export function footPath(source,{id},events,{turn=0,move=0,seconds=.17,speed=0,advance=0}){
  check([turn,move,seconds,speed,advance].every(x=>Number.isFinite(x)&&x>=0)&&seconds>0,'请检查脚步试算参数')
  const project=structuredClone(source)
  const {supports,bedId}=source.metadata.grade
  const sample=projectFloor(source)
  const height=p=>{
    const hit=sample(p)
    check(hit.valid&&hit.body===bedId&&hit.unit==='m','脚步超出可确认的地形')
    return hit.point[1]
  }
  const duration=Math.max(2,Math.round(source.fps*seconds))
  const phase=1000*speed/source.fps,lead=advance*source.fps
  const edits=[]
  for(const [tick,f] of project.frames.entries()){
    const actor=f.actors.find(a=>a.id===id),j=actor.joints,next={...j}
    for(const side of sides){
      if(supported(supports,tick,side))continue
      let active=0,shift=[0,0,0],yaw=0,fade=0,timing=[0,0,0]
      for(const ev of events){
        if(ev.side!==side||Math.abs(ev.t-tick)>=duration)continue
        if(supports.some(w=>w.side===side&&w.start<=Math.max(tick,ev.t)&&w.end>=Math.min(tick,ev.t)))continue
        const length=Math.min(duration,...supports.filter(w=>w.side===side).map(w=>Math.max(w.start-ev.t,ev.t-w.end)))
        const weight=ease(1-Math.abs(ev.t-tick)/length)
        if(weight===0)continue
        fade=Math.max(fade,weight)
        const importance=weight*(-ev.start)
        shift=add(shift,mul(ev.shift,importance))
        timing=add(timing,mul(unit(ev.shift,[0,0,0]),(tick-ev.t+lead)*importance))
        yaw+=ev.yaw*importance
        active+=importance
      }
      if(!active)continue
      shift=add(mul(shift,move*fade/active),mul(timing,phase*.001*fade/active))
      yaw*=turn*fade/active
      if(len(shift)<1e-10&&Math.abs(yaw)<1e-10)continue
      const [u,k,a,b]=['Thigh','Shin','Foot','Toes'].map(x=>j[side+x])
      const ankle=add(a,shift)
      ankle[1]+=height(ankle)-height(a)
      check(dist(ankle,a)<=.036,'脚跟改动超出 36 毫米')
      const direction=rotate(axisAngle(up,yaw),unit(flat(sub(b,a))))
      const toeClear=b[1]-height(b),span=dist(a,b)
      let toe=add(ankle,rotate(axisAngle(up,yaw),sub(b,a)))
      for(let pass=0;pass<8;pass++){
        const dy=height(toe)+toeClear-ankle[1]
        check(Math.abs(dy)<span,'坡面超出脚掌可达范围')
        toe=add(ankle,mul(direction,Math.sqrt(span*span-dy*dy)))
        toe[1]+=dy
      }
      check(Math.abs(toe[1]-height(toe)-toeClear)<1e-7,'脚尖贴坡未收敛')
      const knee=len(shift)<1e-10?k:kneeAt(u,k,a,ankle)
      check(knee,'改动超出腿长或膝盖已伸直')
      next[side+'Shin']=knee
      next[side+'Foot']=ankle
      next[side+'Toes']=toe
      edits.push({tick,side,shift:sub(ankle,a),yaw,knee:sub(knee,k),toe:sub(toe,b)})
    }
    if(next.LeftFoot!==j.LeftFoot||next.RightFoot!==j.RightFoot){
      const changed=rotatedLegs(actor,next)
      for(const side of sides)for(const part of ['Thigh','Shin','Foot']){
        const key=side+part
        if(part==='Foot'?next[key]!==j[key]:next[side+'Shin']!==j[side+'Shin'])actor.rotations[key]=changed[key]
      }
      actor.joints=next
    }
  }
  return {project,edits}
}
