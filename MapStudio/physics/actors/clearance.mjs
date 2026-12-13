import {add,sub,mul,clamp,unit,axisAngle,rotate,flat,mix,ease} from './math.mjs'
import {local} from './contacts.mjs'

// Unsigned centerline-to-box distance minus radius. This bounds overlap if
// the centerline enters the box. It is not penetration depth in that case.
export function segmentGap(a,b,r,h) {
  const v=sub(b,a),knots=[0,1]
  for(let k=0;k<3;k++){
    if(Math.abs(v[k])<1e-10)continue
    for(const x of [-h[k],h[k]]){
      const t=(x-a[k])/v[k]
      if(t>0&&t<1)knots.push(t)
    }
  }
  knots.sort((x,y)=>x-y)
  let result=Infinity
  // Closest box feature is constant between consecutive slab crossings.
  // Minimize the squared distance to that feature on each interval.
  for(let i=1;i<knots.length;i++){
    const lo=knots[i-1],hi=knots[i],mid=(lo+hi)/2
    let vv=0,dv=0
    for(let k=0;k<3;k++){
      const value=a[k]+v[k]*mid
      if(Math.abs(value)<=h[k])continue
      vv+=v[k]*v[k]
      dv+=(a[k]-Math.sign(value)*h[k])*v[k]
    }
    const u=vv?clamp(-dv/vv,lo,hi):mid
    let d=0
    for(let k=0;k<3;k++)d+=Math.max(0,Math.abs(a[k]+v[k]*u)-h[k])**2
    result=Math.min(result,d)
  }
  return Math.sqrt(result)-r
}

export function surfaceGaps(parts,surface) {
  const gaps={}
  for(const {a,b,radius,key} of parts){
    gaps[key]=segmentGap(local(surface,a),local(surface,b),radius,surface.halfExtents)
  }
  return {bodyId:surface.id,gaps}
}

export function aboveEdge(p,h,r) {
  const [x,y,z]=p
  const lateral=Math.hypot(Math.max(0,Math.abs(x)-h[0]),Math.max(0,Math.abs(z)-h[2]))
  if(lateral>=3*r)return p
  // Ease the clearance correction beyond the physical edge. The vertical
  // derivative of the sharp rounded lip diverges as the palm leaves it.
  return [x,y+Math.max(0,h[1]+r-y)*ease(1-lateral/(3*r)),z]
}

// Preserve leg lengths. For a planted foot change only the knee plane.
// A swinging leg can also turn at the hip without changing sole height.
export function clearKnee(j,s,body,freedom) {
  const a=j[s+'Thigh'],b=j[s+'Shin'],c=j[s+'Foot']
  if(!a||!b||!c)return
  const x=local(body,a),z=local(body,c),h=body.halfExtents
  const gap=(p,to)=>{
    const y=local(body,p)
    return Math.min(segmentGap(x,y,.063,h),segmentGap(y,to,.047,h))
  }
  const initial=gap(b,z)
  if(initial>=0)return
  const n=unit(sub(c,a)),relative=sub(b,a)
  const around=(p,axis,rad)=>add(a,rotate(axisAngle(axis,rad),sub(p,a)))
  const up=[0,1,0]
  const bound=.28*ease(freedom*6)
  let bestTurn
  for(const yaw of bound>0?[0,bound,-bound]:[0]){
    let angle=0
    const sample=t=>{
      const rad=t*yaw
      const knee=around(add(a,rotate(axisAngle(n,t*angle),relative)),up,rad)
      const foot=around(c,up,rad)
      return {knee,foot,d:gap(knee,local(body,foot))}
    }
    let best=sample(1).d
    for(let k=1;k<=12&&best<0;k++){
      let selected=angle
      for(const sign of [1,-1]){
        angle=.42/12*sign*k
        const d=sample(1).d
        if(d>best){best=d;selected=angle}
      }
      angle=selected
    }
    if(best<0)continue
    let lo=0,hi=1
    for(let i=0;i<10;i++){
      const mid=(lo+hi)/2
      if(sample(mid).d<0)lo=mid
      else hi=mid
    }
    const cost=hi*Math.hypot(angle,1.25*yaw)
    if(!bestTurn||cost<bestTurn.cost)bestTurn={...sample(hi),yaw:hi*yaw,cost}
  }
  if(!bestTurn)return
  j[s+'Shin']=bestTurn.knee
  if(bestTurn.yaw){
    j[s+'Foot']=bestTurn.foot
    if(j[s+'Toes'])j[s+'Toes']=around(j[s+'Toes'],up,bestTurn.yaw)
  }
}

// Round an unweighted leg around the outside of a finite support. Radial
// steering is continuous across the corner where the nearest face changes.
export function steer(j,s,goal,body,heel,free) {
  const b=j[s+'Shin']
  if(!b||free<=0)return goal
  const p=local(body,b),q=local(body,goal),h=body.halfExtents
  const shin=segmentGap(p,q,.047,h),foot=segmentGap(q,q,heel,h)
  const along=foot<shin?1:clamp((p[1]-h[1])/Math.max(.001,p[1]-q[1]))
  const dir=unit(flat(mix(p,q,along)),[1,0,0])
  const gap=Math.min(shin,foot)
  // An unweighted foot may advance several centimetres per work frame.
  // Spread the turn across the approach to the edge.
  const amount=free*.067*ease((.096-gap)/.14)
  return add(goal,mul(rotate(body.rotation??[0,0,0,1],dir),amount))
}
