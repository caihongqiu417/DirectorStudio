export const sides = ['Left', 'Right']
export const sub = (a,b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]]
export const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
export const norm = a => Math.hypot(...a)
export const mid = (a,b) => a.map((v,k)=>(v+b[k])/2)
export const hip = j => mid(j.LeftThigh,j.RightThigh)
const xz = (a,b) => Math.hypot(a[0]-b[0],a[2]-b[2])
const limbs = sides.flatMap(s => [
  ['Thigh','Shin','Foot'], ['UpperArm','Forearm','Hand']
].map(chain => chain.map(k => s+k)))
const chains = [...limbs, ...sides.flatMap(s=>[['Pelvis',s+'Thigh'],['Chest',s+'UpperArm'],[s+'Foot',s+'Toes']]),
  ['Pelvis','Spine','Chest','Neck','Head']]
export const joints = [...new Set(chains.flat())]

export function peak(xs, min=false, offset=0) {
  let p = null
  xs.forEach((value,i)=>{
    if (value != null && (!p || (min ? value<p.value : value>p.value))) p={tick:i+offset,value}
  })
  return p
}

function runs(xs, test) {
  const spans=[]
  for (let i=0;i<xs.length;) {
    if (!test(xs[i])) { i++; continue }
    const start=i++
    while (i<xs.length && test(xs[i])) i++
    spans.push({start,end:i-1})
  }
  return spans
}

// Use vector differences before taking magnitudes, including for a reversal at constant speed.
function derivatives(rows,k,fps) {
  const velocity=rows.map((j,i)=>i ? sub(j[k],rows[i-1][k]).map(x=>x*fps) : null)
  const acceleration=velocity.map((v,i)=>v && velocity[i+1] ?
    sub(velocity[i+1],v).map(x=>x*fps) : null)
  return {speed:velocity,acceleration}
}

function flex(j,[a,b,c]) {
  const u=sub(j[b],j[a]), v=sub(j[c],j[b]), d=norm(u)*norm(v)
  return d>0 ? Math.acos(Math.max(-1,Math.min(1,dot(u,v)/d))) : null
}

export function dynamics(raw,solved,{fps,limits,issues}) {
  const motion={}, bones={}, bends={}
  for (const joint of joints) {
    const a=derivatives(raw,joint,fps), b=derivatives(solved,joint,fps)
    const report=motion[joint]={}
    for (const key of ['speed','acceleration']) {
      const before=a[key].map(v=>v && norm(v)), after=b[key].map(v=>v && norm(v))
      const change=a[key].map((v,i)=>v && norm(sub(b[key][i],v)))
      const delta=peak(change)
      if (delta) Object.assign(delta,{raw:before[delta.tick],solved:after[delta.tick]})
      report[key]={raw:peak(before),solved:peak(after),delta}
      change.forEach((value,tick)=>{
        if (value>limits[key]) issues.push({type:key+'Change',joint,tick,value,raw:before[tick],solved:after[tick]})
      })
    }
  }
  for (const chain of chains) for (let k=1;k<chain.length;k++) {
    const a=chain[k-1], b=chain[k], length=j=>norm(sub(j[b],j[a]))
    const x=raw.map(length), y=solved.map(length)
    const drift=v=>peak(v.map(m=>Math.abs(m-v[0])))
    const changes=x.map((m,i)=>Math.abs(y[i]-m)), error=peak(changes)
    const spans=runs(changes,v=>v>limits.bone)
    Object.assign(error,{raw:x[error.tick],solved:y[error.tick],spans,
      count:spans.reduce((n,p)=>n+p.end-p.start+1,0)})
    // Neck to Head can span omitted vertebrae in the 19-point export.
    bones[b]={from:a,initial:x[0],rawDrift:drift(x),solvedDrift:drift(y),error}
    const {rawDrift}=bones[b]
    if (b!=='Head' && rawDrift.value>limits.bone) issues.push({type:'sourceBoneDrift',joint:b,...rawDrift})
    if (error.count) issues.push({type:'boneChange',joint:b,...error})
  }
  for (const chain of limbs) {
    const joint=chain[1]
    const steps=rows=>{
      const angles=rows.map(j=>flex(j,chain))
      return angles.map((v,i)=>v==null || angles[i-1]==null ? null : v-angles[i-1])
    }
    const x=steps(raw),y=steps(solved)
    const delta=x.map((v,i)=>v==null || y[i]==null ? null : Math.abs(y[i]-v))
    const absolute=arr=>peak(arr.map(v=>v==null ? null : Math.abs(v)))
    bends[joint]={raw:absolute(x),solved:absolute(y),delta:peak(delta)}
    delta.forEach((value,tick)=>{
      if (value>limits.bend) issues.push({type:'bendChange',joint,tick,value,raw:x[tick],solved:y[tick]})
    })
  }
  return {motion,bones,bends}
}

function path(points,leg,start=0,end=points.length-1) {
  let travel=0
  for (let i=start+1;i<=end;i++) travel+=xz(points[i-1],points[i])
  const [x,,z]=sub(points[end],points[start])
  return {travel,legLengths:travel/leg,displacement:[x,z]}
}

export function placement(raw,solved,bones,{contacts,issues,limits}) {
  const leg=sides.reduce((n,s)=>n+bones[s+'Shin'].initial+bones[s+'Foot'].initial,0)/2
  if (!(leg>0)) throw Error('Missing reference leg length')
  const a=raw.map(hip), b=solved.map(hip)
  const offset=peak(a.map((p,i)=>xz(p,b[i])))
  if (offset.value>limits.hip) issues.push({type:'hipOffset',...offset})
  // Split at contact changes. Include the step across each boundary exactly once.
  const cuts=[...new Set([0,raw.length,...contacts.flatMap(c=>[c.start,c.end+1])])].sort((x,y)=>x-y)
  const windows=cuts.slice(0,-1).map((start,i)=>{
    const end=cuts[i+1]-1, prev=Math.max(0,start-1)
    const supports=contacts.filter(c=>c.start<=start && start<=c.end).map(c=>(c.side||'')+c.kind)
    return {start,end,supports,raw:path(a,leg,prev,end),solved:path(b,leg,prev,end)}
  })
  return {leg,raw:path(a,leg),solved:path(b,leg),offset,windows}
}

export function feet(raw,solved,{floor,rig,contacts,limits,issues}) {
  if (floor===null) return null
  function measure(rows) {
    const pads={}, minima={}
    for (const side of sides) {
      const heel=rows.map(j=>j[side+'Foot'][1]-rig.heel-floor)
      const toe=rows.map(j=>j[side+'Toes'][1]-rig.toe-floor)
      pads[side]={heel,toe,sole:heel.map((v,i)=>Math.min(v,toe[i]))}
      minima[side]={heel:peak(heel,true),toe:peak(toe,true)}
    }
    const clearance=pads.Left.sole.map((v,i)=>Math.min(v,pads.Right.sole[i]))
    const airborne=runs(clearance,g=>g>limits.air).map(({start,end})=>({
      start,end,apex:peak(clearance.slice(start,end+1),false,start)
    }))
    const plants=contacts.filter(c=>c.kind==='foot').map(({side,start,end})=>{
      const data=pads[side]
      const range=arr=>arr.slice(start,end+1)
      const pad=(key,joint)=>{
        const height=range(data[key]), points=range(rows).map(j=>j[side+joint])
        const drift=(a,b)=>peak(points.slice(a,b+1).map(p=>xz(p,points[a])),false,start+a)
        // Re-anchor on landing. A raised heel rotating about a fixed toe is free to move.
        const planted=runs(height,g=>Math.abs(g)<=limits.contact)
        const slip=planted.map(p=>drift(p.start,p.end)).sort((a,b)=>b.value-a.value)[0]??null
        return {min:peak(height,true,start),max:peak(height,false,start),drift:drift(0,height.length-1),slip}
      }
      return {side,start,end,heel:pad('heel','Foot'),toe:pad('toe','Toes'),
        maxSoleGap:peak(range(data.sole),false,start)}
    })
    return {minima,min:peak(clearance,true),apex:peak(clearance),airborne,plants}
  }
  const a=measure(raw), b=measure(solved)
  for (const side of sides) for (const pad of ['heel','toe']) {
    const p=b.minima[side][pad]
    if (p.value < -limits.ground) issues.push({type:'belowFloor',side,pad,...p})
  }
  for (const {side,heel,toe,maxSoleGap} of b.plants) {
    if (maxSoleGap.value>limits.contact) issues.push({type:'floatingPlant',side,...maxSoleGap})
    for (const [pad,p] of Object.entries({heel,toe})) {
      if (p.slip?.value>limits.slip) issues.push({type:'footSlip',side,pad,...p.slip})
    }
  }
  return {raw:a,solved:b}
}
