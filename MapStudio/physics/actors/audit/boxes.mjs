import {sub,norm,mid,hip,sides,peak} from './motion.mjs'

const xyz=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>Number.isFinite(v[i]))

// Convert world positions to local coordinates using the transpose of the box basis.
function frame(box) {
  const {position,halfExtents:h,rotation:q=[0,0,0,1]}=box
  if (!xyz(position)||!xyz(h)||h.some(v=>v<=0)||!Array.isArray(q)||q.length!==4||
      !Number.isFinite(norm(q))||Math.abs(1-norm(q))>1e-5) throw Error('Invalid box '+box.id)
  const [x,y,z,w]=q.map(v=>v/norm(q))
  const local=p=>{
    const [a,b,c]=sub(p,position)
    return [
      (1-2*(y*y+z*z))*a+2*(x*y+w*z)*b+2*(x*z-w*y)*c,
      2*(x*y-w*z)*a+(1-2*(x*x+z*z))*b+2*(y*z+w*x)*c,
      2*(x*z+w*y)*a+2*(y*z-w*x)*b+(1-2*(x*x+y*y))*c
    ]
  }
  return {local,h,q}
}

// Convex squared distance, with a monotone derivative even at slab boundaries.
// Solve for its minimum without the production solver's feature partition.
function closest(a,b,h,r) {
  const v=sub(b,a)
  let lo=0,hi=1
  for (let i=0;i<36 && a!==b;i++) {
    const t=(lo+hi)/2
    let slope=0
    for (let k=0;k<3;k++) {
      const p=a[k]+t*v[k]
      slope+=v[k]*(p-Math.min(h[k],Math.max(-h[k],p)))
    }
    if (slope<0) lo=t
    else hi=t
  }
  const t=a===b ? 0 : (lo+hi)/2
  const p=a.map((x,k)=>x+t*v[k])
  const d=p.map((x,k)=>Math.abs(x)-h[k])
  return {value:norm(d.map(x=>Math.max(0,x)))-r,t,p,d}
}

function parts(j,rig) {
  const seat=hip(j),back=mid(j.LeftUpperArm,j.RightUpperArm)
  const out=[['seat',seat,seat,rig.seat],['back',back,back,rig.back],
    ['torso',j.Pelvis,j.Chest,.115],['head',j.Head,j.Head,.104]]
  for (const s of sides) {
    const [a,b,c,d,e,f,g]=['Thigh','Shin','Foot','Toes','UpperArm','Forearm','Hand'].map(k=>j[s+k])
    out.push([s+'Thigh',a,b,.063],[s+'Shin',b,c,.047],[s+'Heel',c,c,rig.heel],[s+'Foot',c,d,rig.toe],
      [s+'Shoulder',e,e,.065],[s+'UpperArm',e,f,.043],[s+'Forearm',f,g,.034],[s+'Hand',g,g,rig.hand])
  }
  return out
}

const nearer=(a,b)=>a && a.value<=b.value ? a : b
function measure(rows,frames,ctx,channels) {
  const {limits,rig}=ctx
  const byPart={},sweptOnly=[],samples=[]
  let min=null,nearEdge=null,channelError=null,checked=0,skipped=0,previous={}
  for (let tick=0;tick<rows.length;tick++) {
    const {local,h,q}=frames[tick], last=frames[tick-1]
    const sweep=last && h.every((x,k)=>x===last.h[k]) &&
      (q.every((x,k)=>x===last.q[k])||q.every((x,k)=>x===-last.q[k]))
    if (last && !sweep) skipped++
    const row={}, balls={}
    for (const [part,a,b,r] of parts(rows[tick],rig)) {
      const x=local(a), y=a===b ? x : local(b)
      const {value,t,p,d}=closest(x,y,h,r)
      const hit={part,tick,value,t,local:p}
      row[part]=hit
      min=nearer(min,hit)
      byPart[part]=nearer(byPart[part],hit)
      if (value<=limits.edge && d.filter(z=>z>=-limits.edge).length>=2) nearEdge=nearer(nearEdge,hit)
      const expected=channels?.[tick]?.[part]
      if (Number.isFinite(expected)) {
        checked++
        const error=Math.abs(expected-value)
        if (!channelError||error>channelError.value) channelError={part,tick,value:error}
      }
      // A swept sphere against the true rounded edge, not an expanded rectangular box.
      function ball(key,point,radius,gap) {
        balls[key]={point,gap}
        if (!sweep||gap<=1e-9||previous[key].gap<=1e-9) return
        const m=closest(previous[key].point,point,h,radius)
        if (m.value<=1e-9) sweptOnly.push({part:key,tick,value:m.value,fraction:m.t,
          startGap:previous[key].gap,endGap:gap})
      }
      if (x===y) ball(part,x,r,value)
      if (part.endsWith('Foot')) ball(part.slice(0,-4)+'Toes',y,r,closest(y,y,h,r).value)
    }
    previous=balls
    samples.push(row)
  }
  return {samples,summary:{min,nearEdge,byPart,sweptOnly,skippedSweepIntervals:skipped,checked,channelError}}
}

const trunk=['torso','head','back','LeftShoulder','RightShoulder']
function support(c,rows,samples,frames,ctx,source) {
  const {kind,side,start,end}=c, {fps,limits,rig}=ctx
  const part=kind==='hand'?side+'Hand':kind
  const gaps=[],errors=[]
  for (let i=start;i<=end;i++) {
    const row=samples[i]
    const hit=kind==='back'?trunk.map(k=>row[k]).reduce(nearer):row[part]
    gaps.push(Math.abs(hit.value))
    if (kind==='back') errors.push(Math.abs(hit.value))
    else {
      const [x,y,z]=hit.local, [u,v,w]=frames[i].h
      const anchor=c.slide&&kind==='hand'?source.local(source.raw[i][part]):c.anchor
      const free=kind==='seat'||!anchor
      errors.push(Math.hypot(free?Math.max(0,Math.abs(x)-u):x-anchor[0],y-v-rig[kind],
        free?Math.max(0,Math.abs(z)-w):z-anchor[2]))
    }
  }
  const result={maxAbsGap:peak(gaps,false,start),maxTargetError:peak(errors,false,start)}
  if (kind==='hand' && end+1<rows.length) {
    const tick=end+1, gap=i=>samples[i][part].value
    let clear=tick
    while (clear<rows.length && gap(clear)<=limits.contact) clear++
    result.release={tick,gap:gap(tick),firstClear:clear<rows.length?clear:null,
      speed:norm(sub(rows[tick][part],rows[end][part]))*fps}
  }
  return result
}

export function boxes(take,solved,ctx) {
  const {actorId,contacts,issues,limits}=ctx, refs=take.config?.surfaces??[]
  const out=[]
  for (const c of contacts) if (c.kind!=='foot'&&!refs.some(o=>o.id===c.body)) throw Error('Missing surface '+c.body)
  for (const ref of refs) {
    const bodyId=ref.id
    const frames=solved.map((_,i)=>frame({...ref,...take.bodies?.[i]?.find(o=>o.id===bodyId)}))
    const channels=take.channels?.map(ch=>ch.clearances?.find(o=>o.bodyId===bodyId)?.gaps)
    const a=measure(take.raw,frames,ctx),b=measure(solved,frames,ctx,channels)
    const {byPart,channelError,sweptOnly}=b.summary
    for (const hit of Object.values(byPart)) if (hit.value < -limits.overlap) issues.push({type:'boxOverlap',bodyId,...hit})
    for (const hit of sweptOnly) issues.push({type:'boxSweep',bodyId,...hit})
    if (channelError?.value>1e-6) issues.push({type:'clearanceMismatch',bodyId,...channelError})
    const supports=contacts.filter(c=>c.kind!=='foot'&&c.body===bodyId).map(c=>{
      const {kind,side='',start,end}=c
      const source={local:frame(ref).local,raw:take.raw}
      const raw=support(c,take.raw,a.samples,frames,ctx,source), adjusted=support(c,solved,b.samples,frames,ctx,source)
      const {maxTargetError,maxAbsGap,release}=adjusted
      if (maxAbsGap.value>limits.contact || maxTargetError.value>limits.target)
        issues.push({type:'missedSupport',bodyId,kind,side,...(maxAbsGap.value>limits.contact?maxAbsGap:maxTargetError)})
      if (release) {
        if (release.gap<=limits.contact) issues.push({type:'stillNearAtRelease',bodyId,side,tick:release.tick,value:release.gap})
        release.event=take.events?.some(e=>e.type==='actor.release'&&e.actorId===actorId&&e.kind===kind&&
          e.bodyId===bodyId&&e.side===side&&e.tick===release.tick)??null
        if (release.event===false) issues.push({type:'missingRelease',bodyId,side,tick:release.tick})
      }
      return {kind,side,start,end,raw,solved:adjusted}
    })
    out.push({bodyId,raw:a.summary,solved:b.summary,supports})
  }
  return out
}
