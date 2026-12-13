// Offline pose proposals for walks captured on a level stage. Unit is metres.
// 'sample' must identify the actual upward-facing surface under a world point.
import {add,sub,len,dot,dist,mul,unit,flat,clamp,mix,ease} from '../../actors/math.mjs'
import {sides} from '../../actors/contacts.mjs'

const move=(p,dy)=>[p[0],p[1]+dy,p[2]]
const project=(d,n)=>sub(d,mul(n,dot(d,n)))
function requireOK(ok,text){if(!ok)throw Error(text)}
function at(sample,p,base,maxChange){
  const hit=sample([p[0],base,p[2]])
  requireOK(hit?.valid&&hit.unit==='m'&&hit.normal?.[1]>.75&&
    Number.isFinite(hit.point?.[1])&&Math.abs(hit.point[1]-base)<=maxChange,'未找到可用的缓坡表面')
  return hit.point[1]
}

function footPlan(frame,side,{sample,floor,rig,maxChange}){
  const j=frame.joints
  const a=j[side+'Thigh'],b=j[side+'Shin'],ankle=j[side+'Foot'],toe=j[side+'Toes']
  requireOK([a,b,ankle,toe].every(p=>p?.length===3&&p.every(Number.isFinite)),'需要完整的腿和脚尖关节')
  const upper=dist(a,b),lower=dist(b,ankle)
  const soleLength=dist(ankle,toe),heading=flat(sub(toe,ankle))
  requireOK(Math.min(upper,lower,soleLength,len(heading))>1e-5,'腿或脚掌长度无效')
  // Preserve captured swing clearance above each local patch. Only a pad
  // already supporting the actor is eligible for a floor pin.
  const support=frame.contacts?.some(c=>c.side===side&&c.kind==='foot'&&c.touching&&c.weight===1)
  const height=(p,r)=>{
    const gap=p[1]-r-floor
    return r+(support&&Math.abs(gap)<.003?0:Math.max(0,gap))
  }
  const heelY=at(sample,ankle,floor,maxChange)+height(ankle,rig.heel)
  const foot=move(ankle,heelY-ankle[1])
  const toeY=height(toe,rig.toe)
  // There is no reason to force two simultaneous pins when the heel rises.
  // A nearly vertical swinging foot can otherwise be asked to stretch.
  const released=ease((Math.max(ankle[1]-rig.heel,toe[1]-rig.toe)-floor-.003)/(.55*soleLength))
  // Intersect the sphere around the fixed heel with the ground profile
  // along the original heading. Keep the heel's horizontal anchor unchanged.
  const forward=unit(heading)
  let end=toe
  for(let i=0;i<12;i++){
    const dy=(at(sample,end,floor,maxChange)+toeY-heelY)*(1-released)+(toe[1]-ankle[1])*released
    requireOK(Math.abs(dy)<soleLength,'坡面超过脚掌能跨越的高度')
    const next=move(add(foot,mul(forward,Math.sqrt(soleLength**2-dy**2))),dy)
    const error=dist(next,end)
    end=next
    if(error<1e-7)break
  }
  const target=at(sample,end,floor,maxChange)+toeY
  requireOK(released>0||Math.abs(end[1]-target)<.00001,'脚掌与坡面未收敛')
  const raise=Math.max(0,target-end[1])
  foot[1]+=raise
  end[1]+=raise
  const horizontal=len(flat(sub(foot,a)))
  const span=Math.sqrt(Math.max(0,(upper+lower)**2-horizontal**2))
  const ceiling=foot[1]-a[1]+span
  return {side,a,b,ankle,upper,lower,foot,end,ceiling,dy:foot[1]-ankle[1],forward}
}

// Minimize the height correction's variation while respecting both legs'
// reach at every frame. All calculations use the complete take, independent
// of playback direction. The smoothing interval is expressed in seconds.
function heightCurve(plans,fps,seconds,limit){
  const target=plans.map(row=>(row[0].dy+row[1].dy)/2)
  const max=plans.map(row=>Math.min(limit,...row.map(f=>f.ceiling)))
  requireOK(max.every(v=>v>=-limit),'超出骨盆允许的调整范围')
  const curve=target.map((v,i)=>clamp(v,-limit,max[i]))
  const k=(seconds*fps)**2
  for(let pass=0;pass<400;pass++){
    let change=0
    for(let t=0;t<curve.length;t++){
      const i=pass%2?curve.length-1-t:t
      const neighbors=Number(i>0)+Number(i<curve.length-1)
      const y=(target[i]+k*((curve[i-1]??0)+(curve[i+1]??0)))/(1+k*neighbors)
      const next=clamp(y,-limit,max[i])
      change=Math.max(change,Math.abs(curve[i]-next))
      curve[i]=next
    }
    if(change<1e-8)break
  }
  return curve
}

function fitKnee(j,{side,a,b,ankle,upper,lower,foot,end,forward}){
  const start=j[side+'Thigh']
  const chord=sub(foot,start),d=len(chord),axis=unit(chord)
  requireOK(d>1e-6&&d>=Math.abs(upper-lower)&&d<=upper+lower+1e-8,'目标超出腿长')
  const x=(upper**2-lower**2+d*d)/(2*d)
  const radius=Math.sqrt(Math.max(0,upper**2-x*x))
  const old=project(sub(b,a),unit(sub(ankle,a)))
  const guide=unit(project(forward,axis),unit(project([1,0,0],axis)))
  let pole=unit(project(old,axis),guide)
  if(radius>len(old)+.001&&len(old)<.035){
    if(dot(pole,guide)<0)pole=mul(pole,-1)
    pole=unit(mix(guide,pole,len(old)/.035),guide)
  }
  j[side+'Shin']=add(add(start,mul(axis,x)),mul(pole,radius))
  j[side+'Foot']=foot
  j[side+'Toes']=end
}

export function fitWalking(frames,{sample,floor,rig,fps,seconds=.1,maxChange=.30}={}){
  requireOK(Array.isArray(frames)&&frames.length>0&&typeof sample==='function'&&
    Number.isFinite(floor)&&[fps,maxChange,rig?.heel,rig?.toe].every(v=>Number.isFinite(v)&&v>0)&&
    Number.isFinite(seconds)&&seconds>=0,'需要帧率、平面高度和脚跟脚尖半径')
  const plans=frames.map(frame=>{
    requireOK(!frame.contacts?.some(c=>c.kind!=='foot'&&c.weight>0),'同时存在手撑或座具，保留原版')
    return sides.map(s=>footPlan(frame,s,{sample,floor,rig,maxChange}))
  })
  const curve=heightCurve(plans,fps,seconds,maxChange)
  return frames.map(({joints},i)=>{
    const offset=curve[i]
    const output=Object.fromEntries(Object.entries(joints).map(([k,v])=>[k,move(v,offset)]))
    for(const plan of plans[i])fitKnee(output,plan)
    return {joints:output,offset}
  })
}
