import {add,sub,mul,dist,unit,flat,dot,ease,clamp} from '../../../actors/math.mjs'
import {rotatedLegs} from '../legs.mjs'
import {projectFloor} from '../recheck/fit/case.mjs'

function knee(hip,guide,foot,h,f){
  const a=dist(hip,guide),b=dist(guide,foot),length=dist(f,h)
  if(!(length>Math.abs(a-b)&&length<=a+b+1e-6))throw Error('承重调整超出腿长')
  const dir=unit(sub(f,h))
  const x=(a*a-b*b+length*length)/(2*length)
  const radius=Math.sqrt(Math.max(0,a*a-x*x))
  const prev=unit(sub(foot,hip)),bend=sub(guide,hip)
  const delta=sub(bend,mul(prev,dot(prev,bend)))
  const pole=unit(sub(delta,mul(dir,dot(delta,dir))),unit(flat(sub(guide,foot))))
  return add(h,add(mul(dir,x),mul(pole,radius)))
}

// Use the planted foot opposite the first load as an anchor. Lower the
// pelvis through that support, carrying the free foot only within measured
// sole clearance. Keep the authored stance targets, not the old shin angle.
export function brace(take,plan,depthMM){
  const support=take.metadata.grade.supports
  const base=support.find(w=>w.side!==plan.side&&w.start<=plan.tick&&w.end>=plan.tick)
  if(!base||!Number.isFinite(depthMM)||depthMM<=0||depthMM>40)throw Error('缺少承重或下沉超出 40 毫米')
  const start=base.start,end=base.end
  const follow=support.find(w=>w.side===plan.side&&w.start>end)
  if(!follow||follow.start<=plan.tick||start>=plan.tick)throw Error('需要起势和恢复时间')
  const out=structuredClone(take)
  const sample=projectFloor(take)
  const {heel,toe}=take.systems.actors.tracks[plan.id].rig
  const free=(p,r)=>{
    const q=sample(p)
    if(!q.valid||q.body!==take.metadata.grade.bedId||q.normal[1]<.75)throw Error('需要已核对的缓坡地面')
    return p[1]-q.point[1]-r/q.normal[1]-.002
  }
  for(let i=start+1;i<follow.start;i++){
    const rise=ease(clamp((i-start)/(plan.tick-start)))
    const fall=1-ease(clamp((i-end)/(follow.start-end)))
    const d=rise*fall*depthMM/1000
    const a=out.frames[i].actors.find(v=>v.id===plan.id),j=a.joints
    const next=Object.fromEntries(Object.entries(j).map(([k,p])=>[k,sub(p,[0,d,0])]))
    for(const side of ['Left','Right']){
      const [h,k,f,e]=['Thigh','Shin','Foot','Toes'].map(k=>side+k)
      const fixed=support.some(w=>w.side===side&&w.start<=i&&w.end>=i)
      const lower=fixed?0:Math.max(0,Math.min(d,free(j[f],heel),free(j[e],toe)))
      next[f]=sub(j[f],[0,lower,0])
      next[e]=sub(j[e],[0,lower,0])
      next[k]=knee(j[h],j[k],j[f],next[h],next[f])
    }
    a.rotations=rotatedLegs(a,next)
    a.joints=next
  }
  return out
}
