import {auditRelease,verifyGap} from '../releaseaudit/index.mjs'
const dot=(a,b)=>a.reduce((p,x,j)=>p+x*b[j],0)
const vector=a=>Array.isArray(a)&&a.length===3&&[...a].every(Number.isFinite)
const scale=(v,s)=>v.map(x=>x*s)
const subtract=(a,b)=>a.map((x,i)=>x-b[i])
const add=(a,b)=>a.map((x,i)=>x+b[i])
const norm=v=>Math.hypot(...v)
const zero=()=>[0,0,0]
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b))
function requireValue(ok,reason) { if(!ok)throw Error(reason) }

// Minimise squared offset, velocity, acceleration and jerk on the sampled
// nearest-point rays. Each ray has a lower bound to close the gap and an
// upper bound to retain a geometric margin. Units for this solve are mm.
function boundedFit(rows,fps) {
  const n=rows.length
  const matrix=rows.map(()=>new Map())
  const terms=[[[1],.05],[[-1,1],.35],[[1,-2,1],1],[[-1,3,-3,1],.35]]
  for(const [coefficients,base] of terms) {
    const w=base*(fps/24)**(2*(coefficients.length-1))
    for(let start=1-coefficients.length;start<n;start++) {
      for(let a=0;a<coefficients.length;a++) for(let b=0;b<coefficients.length;b++) {
        const i=start+a,j=start+b
        if(i<0||j<0||i>=n||j>=n||!rows[i].max||!rows[j].max)continue
        const value=w*coefficients[a]*coefficients[b]*dot(rows[i].axis,rows[j].axis)
        matrix[i].set(j,(matrix[i].get(j)??0)+value)
      }
    }
  }
  const x=rows.map(r=>r.min)
  for(let pass=0;pass<1024;pass++) {
    let change=0
    for(let index=0;index<n;index++) {
      const i=(pass%2)?n-index-1:index
      const {min,max}=rows[i]
      if(max===min)continue
      const m=matrix[i]
      let sum=0
      for(const [j,c] of m)if(j!==i)sum+=c*x[j]
      const fitted=clamp(-sum/m.get(i),min,max)
      change=Math.max(change,Math.abs(fitted-x[i]))
      x[i]=fitted
    }
    if(change<1e-10)return x
  }
  throw Error('平移曲线没有稳定收敛')
}

// Projection onto convex balls in the three translation coordinates. A valid
// upper bound on the new gap is distance to the *original* closest point pair.
// A valid lower bound is the original global minimum minus the displacement.
function limitMotion(rows,axial,positions,target) {
  requireValue(positions?.length===rows.length&&Array.from(positions).every(vector),'缺少已采实物轨迹')
  const source=positions.map(v=>scale(v,1000))
  const x=axial.map(v=>v.slice())
  const enabled=rows.map((_,i)=>norm(axial[i])>1e-8)
  const constraints=[]
  for(const [i,r] of rows.entries())if(enabled[i]) {
    constraints.push({ids:[i],c:[1],base:scale(axial[i],-1),radius:.45},
      {ids:[i],c:[1],base:zero(),radius:r.max},
      {ids:[i],c:[1],base:scale(r.axis,-r.gap),radius:Math.max(target,r.gap-norm(axial[i]))})
  }
  const coefficients=[[-1,1],[1,-2,1],[-1,3,-3,1]]
  for(let start=0;start<x.length;start++) {
    if(!enabled[start])continue
    let end=start
    while(enabled[end+1])end++
    for(const coeff of coefficients) {
      const degree=coeff.length-1
      let cap=0
      const group=[]
      for(let t=Math.max(0,start-degree);t<=Math.min(x.length-1-degree,end);t++) {
        const base=coeff.reduce((p,k,j)=>add(p,scale(source[t+j],k)),zero())
        const ids=coeff.map((_,j)=>t+j).filter(i=>enabled[i])
        if(t>=start-1&&t+degree<=end+1)cap=Math.max(cap,norm(base))
        group.push({ids,c:ids.map(i=>coeff[i-t]),base})
      }
      for(const item of group) {
        const limit=Math.max(cap,norm(item.base))
        constraints.push({...item,radius:Math.max(0,limit-Math.min(.005,limit*.001))})
      }
    }
    start=end
  }
  for(let iter=0;iter<1024;iter++) {
    let max=0
    for(const {ids,c,base,radius} of constraints) {
      const v=ids.reduce((p,i,j)=>add(p,scale(x[i],c[j])),base)
      const d=norm(v)
      if(d<=radius)continue
      max=Math.max(max,d-radius)
      const correction=scale(v,(1-radius/d)/dot(c,c))
      for(const [j,i] of ids.entries())x[i]=subtract(x[i],scale(correction,c[j]))
    }
    if(max<1e-9)return x
  }
  throw Error('无法同时保持间隙、位置和运动连续性')
}

export function planHold(evidence,{positions,targetMm=1.4,marginMm=.35,maxOffsetMm=4,fadeFrames}={}) {
  const audit=auditRelease(evidence)
  const {cue,copy,vertices,states,duration,fps}=evidence
  fadeFrames??=Math.max(1,Math.round(fps/12))
  requireValue([targetMm,marginMm,maxOffsetMm].every(Number.isFinite)&&marginMm>0&&marginMm<targetMm&&
    targetMm<=audit.policy.enterMm&&maxOffsetMm>0&&Number.isSafeInteger(fadeFrames)&&fadeFrames>=0,'目标或余量无效')
  requireValue(audit.collisionStatus==='linearClear'&&cue.missOnPurpose,'输入未通过原始扫掠，或持有权发生交接')
  requireValue(audit.issues.every(i=>['holdGap','missingIntervals'].includes(i)),'需先核实其他接触')
  const windows=audit.holdGaps
  requireValue(windows.length&&windows.every(([lo,hi])=>lo>cue.carryStart&&hi<cue.frame),'只支持完整的交接前短间隙')
  const rows=evidence.rows.map(({tick,distances})=>{
    const active=windows.some(([a,b])=>tick>=a&&tick<=b)
    const enabled=tick>cue.carryStart&&tick<cue.frame&&windows.some(([a,b])=>tick>=a-fadeFrames&&tick<=b+fadeFrames)
    const gap=distances.giver.mm
    if(!enabled)return {min:0,max:0,axis:zero(),active:false}
    requireValue(Number.isFinite(gap)&&gap>0,'缺少真实持有面的最近点')
    const [hand,prop]=verifyGap(distances.giver).points
    const separation=subtract(hand,prop)
    const axis=scale(separation,1/Math.hypot(...separation))
    axis[0]*=-1 // measured Unity world -> right-handed SDK world
    let limit=Math.min(gap-marginMm,maxOffsetMm)
    for(const [key,pair] of Object.entries(evidence.rolePairs)) {
      if(key==='giver'||pair[1]!==4)continue
      const m=distances[key]
      limit=Math.min(limit,(m.mm??m.lowerMm)-audit.policy.leaveMm)
    }
    const min=active?Math.max(0,gap-targetMm):0
    const max=Math.max(0,limit)
    requireValue(min<=max,'无法在限制范围内消除间隙')
    return {min,max,axis,active,gap}
  })
  const distances=boundedFit(rows,fps)
  const axial=rows.map((row,t)=>scale(row.axis,distances[t]<1e-8?0:distances[t]))
  const solved=limitMotion(rows,axial,positions,targetMm)
  const frames=rows.map(({min,axis,active},tick)=>{
    return {tick,active,position:positions[tick].slice(),delta:scale(solved[tick],.001),
      direct:scale(axis,min/1000),axial:scale(axial[tick],.001)}
  })
  return {schema:'cine/hold-fit@1',copy,vertices,states,fps,duration,prop:evidence.order[4],
    targetMm,marginMm,maxOffsetMm,fadeFrames,windows,frames,previewOnly:true}
}

// The caller supplies an unmodified post-IK pose at this tick, never the
// previous tick's output. Only the prop's world translation changes.
export function previewHold(plan,{copy,prop,tick,position,space='sdk'}) {
  requireValue(plan?.schema==='cine/hold-fit@1'&&copy===plan.copy&&prop===plan.prop&&
    vector(position)&&['sdk','unity'].includes(space)&&Number.isSafeInteger(tick)&&
    tick>=0&&tick<plan.duration&&plan.frames[tick]?.tick===tick,'轨道、物件或位置不符')
  const {delta}=plan.frames[tick]
  const original=plan.frames[tick].position
  const convert=v=>v.map((p,i)=>space==='unity'&&i===0?-p:p)
  requireValue(vector(original)&&norm(subtract(original,convert(position)))<=1e-6,'当前位姿已变化')
  requireValue(vector(delta)&&norm(delta)*1000<=plan.maxOffsetMm+1e-8,'平移量无效')
  return add(position,convert(delta))
}
