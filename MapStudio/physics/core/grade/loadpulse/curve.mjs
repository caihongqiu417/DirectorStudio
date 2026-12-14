import {add,sub,mul,unit,len,dist,flat,dot} from '../../../actors/math.mjs'
import {rotatedLegs} from '../legs.mjs'

const check=(v,s)=>{if(!v)throw Error(s)}

// Match observed peak knee displacement to the beginning of loaded stance.
// Use the side and approach direction from the actor, never the stage axes.
export function pulse(take,raw,audit,{gain=.45,bias=1,spread=.08,thresholdMM=14,lateral=0,lead=0,minAdvance}={}){
  check([gain,bias,spread,thresholdMM,lateral,lead].every(Number.isFinite)&&
    gain>0&&gain<=1.5&&bias>=0&&bias<=3&&spread>.03&&spread<=.2&&thresholdMM>0&&Math.abs(lateral)<=1&&Math.abs(lead)<=.08,
    '缓冲参数超出范围')
  let peak
  for(const w of take.metadata.grade.supports){
    const bone=w.side+'Shin',failed=new Set(audit.perBone[bone].frames)
    for(let i=w.start+1;i<w.end;i++){
      const leg=raw.frames[i].legs[w.side]
      if(!failed.has(i)||!leg.support||leg.impulse<=1e-6)continue
      const delta=sub(leg.knee,leg.actualKnee)
      const size=len(flat(delta))
      if(size*1000>=thresholdMM&&(!peak||peak.size<size))peak={w,i,size,delta}
    }
  }
  if(!peak)return
  const {w,i,size,delta}=peak,side=w.side
  const knee=k=>raw.frames[k].legs[side].knee
  const direction=unit(flat(sub(knee(i+1),knee(i-1))))
  if(dot(direction,unit(flat(delta)))<.6)return
  let onset=i
  while(onset>w.start&&raw.frames[onset-1].legs[side].impulse>1e-6)onset--
  const center=onset-lead*take.fps,width=take.fps*spread
  const vectors=[]
  for(let n=w.start+1;n<w.end;n++){
    const x=(n-center)/width
    const z=Math.min(1,(n-w.start)/width,(w.end-n)/width)
    const k=Math.exp(.5*(1-x*x))*z*z*(3-2*z)*gain*size
    const longitudinal=-x*k*(x>0?1:bias)
    const perpendicular=mul([direction[2],0,-direction[0]],lateral*k)
    const shift=add(mul(direction,longitudinal),perpendicular)
    if(len(shift)<.00001)continue
    vectors.push({n,shift})
  }
  if(!vectors.length)return
  if(minAdvance!==undefined){
    check(Number.isFinite(minAdvance)&&minAdvance>=0&&minAdvance<=1,'支撑前进比例超出范围')
    const corrected=progress(raw,w,direction,vectors,minAdvance)
    if(!corrected.length)return
    return {side,peak,onset,center,direction,vectors:corrected,options:{gain,bias,spread,thresholdMM,lateral,lead,minAdvance}}
  }
  return {side,peak,onset,center,direction,vectors,options:{gain,bias,spread,thresholdMM,lateral,lead}}
}

// Least-squares monotone projection by pooling adjacent violators. Subtract
// a fraction of the original advance first to keep some forward motion.
export function monotone(values){
  const pools=[]
  for(const x of values){
    pools.push({sum:x,n:1})
    while(pools.length>1){
      const b=pools.at(-1),a=pools.at(-2)
      if(a.sum/a.n<=b.sum/b.n)break
      a.sum+=b.sum
      a.n+=b.n
      pools.pop()
    }
  }
  return pools.flatMap(p=>Array(p.n).fill(p.sum/p.n))
}

function progress(raw,w,direction,vectors,fraction){
  const leg=n=>raw.frames[n].legs[w.side]
  const targets=new Map(vectors.map(v=>[v.n,v.shift]))
  const axis=k=>dot(k,direction)
  const min=(1-fraction)*axis(leg(w.start).knee)
  const max=(1-fraction)*axis(leg(w.end).knee)
  const rows=[]
  for(let n=w.start+1;n<=w.end;n++){
    const {knee:k,ankle:f}=leg(n)
    if(axis(k)<axis(leg(n-1).knee)-1e-9)return []
    if(n===w.end)break
    const r=dist(k,f)
    const p=add(f,mul(unit(sub(add(k,targets.get(n)??[0,0,0]),f)),r))
    const base=fraction*axis(k)
    rows.push({n,f,k,p,r,base,value:axis(p)-base})
  }
  const values=monotone(rows.map(v=>v.value))
  return rows.map(({n,f,k,p,r,base},i)=>{
    const offset=Math.min(max,Math.max(min,values[i]))+base-axis(p)
    const footToKnee=flat(sub(add(p,mul(direction,offset)),f))
    const y2=r*r-dot(footToKnee,footToKnee)
    check(y2>0&&k[1]>f[1],'无法保持脚印和小腿长度')
    footToKnee[1]=Math.sqrt(y2)
    return {n,shift:sub(add(f,footToKnee),k)}
  }).filter(v=>len(v.shift)>1e-8)
}

// Reconstruct one planted chain. Preserve both segment lengths, the ankle
// and toe. The airborne side travels with the small vertical pelvis motion.
export function articulate(take,plan){
  const out=structuredClone(take),s=plan.side
  const [hip,knee,ankle,toe]=['Thigh','Shin','Foot','Toes'].map(k=>s+k)
  for(const {n,shift} of plan.vectors){
    check(take.metadata.grade.supports.filter(w=>w.start<=n&&w.end>=n).map(w=>w.side).join()===s,
      '需要唯一承重侧')
    const actor=out.frames[n].actors[0],j=actor.joints
    const h=j[hip],k=j[knee],f=j[ankle]
    const p=add(f,mul(unit(sub(add(k,shift),f)),dist(k,f)))
    const rise=dist(h,k)**2-len(flat(sub(p,h)))**2
    check(rise>0,'大腿无法够到目标膝点')
    const dy=p[1]+Math.sqrt(rise)-h[1]
    check(Math.abs(dy)<.02,'骨盆升降超过 20 毫米')
    const next=Object.fromEntries(Object.entries(j).map(([key,pos])=>[key,add(pos,[0,dy,0])]))
    next[knee]=p
    next[ankle]=f
    next[toe]=j[toe]
    actor.rotations=rotatedLegs(actor,next)
    actor.joints=next
  }
  return out
}
