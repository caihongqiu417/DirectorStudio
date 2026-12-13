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

// Preserve both leg lengths and the foot target. Test small changes in
// the knee plane only when the leg is actually near a support box.
export function clearKnee(j,s,body,limit=.18) {
  const a=j[s+'Thigh'],b=j[s+'Shin'],c=j[s+'Foot']
  if(!a||!b||!c)return
  const x=local(body,a),z=local(body,c),h=body.halfExtents
  const gap=p=>{
    const y=local(body,p)
    return Math.min(segmentGap(x,y,.063,h),segmentGap(y,z,.047,h))
  }
  const initial=gap(b)
  if(initial>=0)return
  const n=unit(sub(c,a)),relative=sub(b,a)
  let best=initial,angle=0
  const sample=rad=>add(a,rotate(axisAngle(n,rad),relative))
  for(let k=1;k<=12;k++){
    for(const sign of [1,-1]){
      const rad=limit/12*sign*k,d=gap(sample(rad))
      if(d>best){best=d;angle=rad}
    }
    if(best>=.001)break
  }
  // Avoid swivelling a supporting knee when the obstacle is physically
  // unreachable with planted feet. Keep the unsolved clearance observable.
  if(best<0) return
  let lo=0,hi=1
  for(let i=0;i<8;i++){
    const mid=(lo+hi)/2
    if(gap(sample(mid*angle))<0)lo=mid
    else hi=mid
  }
  j[s+'Shin']=sample(hi*angle)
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
  const amount=free*.067*ease((.06-gap)/.087)
  return add(goal,mul(rotate(body.rotation??[0,0,0,1],dir),amount))
}
