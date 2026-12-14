import {sub,dot,flat,len,mix,dist} from '../../../actors/math.mjs'
const mm=(a,b)=>1000*len(flat(sub(a,b)))
const max=v=>Math.max(...v)
const rpm=v=>Math.sqrt(v.reduce((s,x)=>s+x*x,0)/v.length)
const length=j=>['Left','Right'].flatMap(side=>['Thigh','Shin','Foot'].map((k,i)=>
  dist(j[side+k],j[side+['Shin','Foot','Toes'][i]])))

// Compare at matched source phase as well as at matched screen time.
// Report each independently so extending the take cannot hide timing drift.
export function cost(original,newer,{plan,time}){
  const a=original.frames,b=newer.frames
  if(original.fps!==newer.fps||b.length!==time.phase.length||time.phase.at(-1)!==a.length-1)
    throw Error('源时间与求解轨不符')
  const interpolate=(i,fn)=>{
    const t=time.phase[i]
    return mix(fn(a[Math.floor(t)]),fn(a[Math.ceil(t)]),t%1)
  }
  const actor={}
  for(const k of ['Pelvis','LeftFoot','RightFoot','LeftShin','RightShin']){
    const dx=b.map((f,i)=>sub(f.joints[k],interpolate(i,q=>q.joints[k])))
    const side=dx.map(u=>1000*Math.abs(dot(u,plan.axis)))
    const active=side.filter((_,i)=>b[i].contacts.some(v=>v.impulse>1e-6))
    actor[k]={lateral:max(side),loaded:active.length?max(active):null,
      horizontal:max(dx.map(u=>1000*len(flat(u)))),vertical:max(dx.map(u=>1000*Math.abs(u[1])))}
  }
  const box=f=>f.box.position
  const byPhase=b.map((f,i)=>mm(box(f),interpolate(i,box)))
  const byTime=a.map((f,i)=>mm(box(f),box(b[i])))
  const boneMM=1000*max(b.map((f,i)=>{
    const old=length(a[Math.floor(time.phase[i])].joints)
    return max(length(f.joints).map((n,i)=>Math.abs(n-old[i])))
  }))
  const end=sub(box(b.at(-1)),box(a.at(-1)))
  return {boneMM,actor,addedFrames:b.length-a.length,addedSeconds:(b.length-a.length)/newer.fps,
    box:{oldTravel:mm(box(a[0]),box(a.at(-1))),travel:mm(box(b[0]),box(b.at(-1))),
      endMM:byPhase.at(-1),xzMM:[1000*end[0],1000*end[2]],phaseRMS:rpm(byPhase),
      phasePeak:max(byPhase),timeRMS:rpm(byTime),timePeak:max(byTime)}}
}
