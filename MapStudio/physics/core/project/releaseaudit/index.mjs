import {verifyGap} from './witness.mjs'
export {trianglePair,verifyGap} from './witness.mjs'

const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
const integer=x=>Number.isSafeInteger(x)&&x>=0
const roles=['giver','receiver','hands']
const need=(ok,message)=>{if(!ok)throw Error(message)}
const between=(t,a,b)=>Number.isFinite(t)&&a<=t&&t<=b
const absolute=m=>m.mm??m.lowerMm
const peek=(a,side)=>a[side]?.[0]??null
const ordered=(a,direction)=>direction===1?a:a.slice().reverse()
function groups(ticks,direction=1) {
  const spans=[]
  for(const t of ticks) {
    const last=spans.at(-1)
    if(last && last[1]+direction===t) last[1]=t
    else spans.push([t,t])
  }
  return spans
}

// 'near' is an editorial tolerance, separate from the geometric observation.
// A missing sample ends both the episode and our ability to infer its timing.
export function contactPhases(samples,{direction=1,enterMm=1.5,leaveMm=3,approachMm=16}={}) {
  need([1,-1].includes(direction)&&Array.isArray(samples)&&samples.length,'帧或方向无效')
  need(enterMm>0&&enterMm<leaveMm&&leaveMm<approachMm&&Number.isFinite(approachMm),'接触带无效')
  const events=[],frames=[],unknown=[]
  let close=false,approaching=false,touch=false,known=false,everTouched=false,everNear=false
  const emit=(kind,tick)=>events.push({kind,tick})
  for(const tick of ordered(Array.from(samples.keys()),direction)) {
    const m=samples[tick]
    if(!m || (m.mm===undefined&&!(m.lowerMm>=approachMm)) || m.pairs===null) {
      unknown.push(tick)
      frames.push({tick,state:'unknown',near:null,intersection:null})
      known=close=approaching=touch=false
      continue
    }
    need(integer(m.pairs)&&Number.isFinite(absolute(m))&&absolute(m)>=0&&(!m.pairs||m.mm===0),'无效接触记录')
    const d=absolute(m),current=m.pairs>0,inside=d<approachMm
    const ambiguous=!known&&d>enterMm&&d<leaveMm
    const now=d<=enterMm||(close&&d<leaveMm)
    if(!approaching&&inside)emit(known?'approach':'startsClose',tick)
    if(!touch&&current)emit(!known?'startsIntersecting':everTouched?'intersectAgain':'intersect',tick)
    if(touch&&!current&&d>=1e-6)emit('separate',tick)
    if(!close&&now)emit(!known?'startsNear':everNear?'nearAgain':'near',tick)
    if(close&&!now)emit('leave',tick)
    if(ambiguous||(!current&&d<1e-6))unknown.push(tick)
    frames.push({tick,state:current?'intersection':ambiguous||d<1e-6?'unknown':now?'near':inside?'approach':'away',
      near:ambiguous?null:now,intersection:current,mm:m.mm??null,lowerMm:m.lowerMm??null,pairs:m.pairs})
    known=!ambiguous
    everTouched||=current
    everNear||=now
    close=now
    touch=current
    approaching=inside
  }
  const list=kind=>events.filter(e=>e.kind===kind).map(e=>e.tick)
  const spans=key=>groups(frames.filter(f=>f[key]).map(f=>f.tick),direction)
  const intersect=spans('intersection'),near=spans('near')
  return {direction,frames,events,unknown,near,intersect,firstApproach:frames.find(f=>!['unknown','away'].includes(f.state))?.tick??null,
    firstIntersection:intersect[0]?.[0]??null,firstNear:near[0]?.[0]??null,
    geometricSeparation:list('separate'),geometricReturn:list('intersectAgain'),
    leave:list('leave'),nearReturn:list('nearAgain')}
}

function validate(data) {
  const {duration:n,fps,copy,vertices,states,rows,order,rolePairs:p,cue}=data
  need(data.schema==='cine/contact-evidence@1'&&[copy,vertices,states].every(hash),'缺少作品或采样摘要')
  need(integer(n)&&n>1&&n===rows.length&&Number.isFinite(fps)&&fps>0,'帧率或长度无效')
  need([cue.frame,cue.carryStart,cue.carryEnd].every(integer)&&cue.carryStart<=cue.frame&&
    cue.frame<cue.carryEnd&&cue.carryEnd<n&&typeof cue.missOnPurpose==='boolean','交接时窗无效')
  need(order.length===5&&order.every(s=>typeof s==='string'&&s.length)&&new Set(order).size===5,'采样对象重复')
  const entries=Object.entries(p)
  need(entries.length===10&&new Set(Object.values(p).map(v=>v.join(','))).size===10,'缺少四手或道具组合')
  for(const [,pair] of entries)need(pair.length===2&&pair.every(integer)&&pair[0]<pair[1]&&pair[1]<5,'对象编号无效')
  need(p.giver[1]===4&&p.receiver[1]===4&&p.hands.includes(p.giver[0])&&p.hands.includes(p.receiver[0]),'交接双方不符')
  for(const [t,row] of rows.entries()) {
    need(row.tick===t&&hash(row.geometry)&&typeof row.reportedContact==='boolean','缺帧或帧号不符')
    for(const [key] of entries)verifyGap(row.distances[key])
  }
  const sweep=data.sweep
  if(sweep!==null) {
    need(sweep.model==='linear'&&hash(sweep.sha)&&sweep.intervals===n-1,'帧间报告不完整')
    const hits=sweep.hits??[]
    need(Array.isArray(hits)&&sweep.clear===(hits.length===0),'遗漏帧间证据')
    for(const h of hits) {
      need(integer(h.tick)&&h.tick<n-1&&integer(h.count)&&h.count>0&&integer(h.a)&&integer(h.b)&&
        h.a<h.b&&h.b<5&&between(h.fraction,h.first,h.last)&&h.first>0&&h.last<1,'帧间时刻无效')
      need(verifyGap(h.measurement)?.through,'帧间相交证据无效')
    }
  }
}

function validateIntervals(data,intervals,enterMm,leaveMm) {
  if(!intervals) return null
  need(intervals.copy===data.copy&&intervals.vertices===data.vertices&&intervals.rows.length===data.duration-1&&
    intervals.enterMm===enterMm&&intervals.leaveMm===leaveMm&&intervals.model==='linear'&&
    between(intervals.resolution,1e-10,1),'帧间距离检查与作品或阈值不符')
  const unresolved=[],hidden=[],transitions=[]
  for(const [t,row] of intervals.rows.entries()) {
    need(t===row.tick,'缺少帧间距离')
    for(const role of roles) {
      const c=row.checks[role]
      need(['outside','thresholds','unresolved','witness'].includes(c.status)&&integer(c.samples),'无效区间分类')
      if(c.status==='unresolved'||c.unresolved?.length)unresolved.push({tick:t,role})
      if(c.status==='witness') {
        const {time,kind,measurement}=c.witness
        verifyGap(measurement)
        need(time>0&&time<1&&(kind==='near'?measurement.mm<=enterMm:kind==='apart'&&absolute(measurement)>=leaveMm),'区间证据与门限不符')
        hidden.push({tick:t,role,kind,time})
      }
      for(const v of c.transitions??[]) {
        verifyGap(v.before)
        verifyGap(v.after)
        const limit=v.limit==='entry'?enterMm:leaveMm
        need(['entry','exit'].includes(v.limit)&&between(v.start,0,1)&&between(v.end,v.start,1)&&
          v.end-v.start<=intervals.resolution&&Math.abs(v.beforeMm-absolute(v.before))<1e-9&&Math.abs(v.afterMm-absolute(v.after))<1e-9&&
          (v.down?v.beforeMm>limit&&v.afterMm<=limit:v.beforeMm<=limit&&v.afterMm>limit),'阈值跨越不成立')
        transitions.push({role,tick:t,limit:v.limit,down:v.down,from:t+v.start,to:t+v.end})
      }
    }
  }
  return {unresolved,hidden,transitions}
}

// Consume validated captures. Reverse playback changes the order of observation,
// not the director's authored release time or the semantics of the source take.
export function auditRelease(data,{intervals=null,direction=1,enterMm=1.5,leaveMm=3,approachMm=16}={}) {
  validate(data)
  const opts={enterMm,leaveMm,approachMm}
  const bounded=validateIntervals(data,intervals,enterMm,leaveMm)
  const phase=(role,dir=1)=>contactPhases(data.rows.map(r=>r.distances[role]),{...opts,direction:dir})
  const forward=Object.fromEntries(roles.map(k=>[k,phase(k)]))
  const playback=direction===1?forward:Object.fromEntries(roles.map(k=>[k,phase(k,direction)]))
  const {cue,rows,sweep}=data
  const {carryStart:start,carryEnd:end}=cue
  const held=forward.giver.frames.slice(start,end)
  const interrupted=held.filter(r=>r.near===false).map(r=>r.tick)
  const after=forward.giver.frames.slice(end)
  const firstClear=after.find(r=>r.near===false)
  const returns=after.filter(r=>r.near&&r.tick>firstClear?.tick).map(r=>r.tick)
  const geometricReturns=after.filter(r=>r.intersection).map(r=>r.tick)
  const broken=groups(interrupted)
  const hits=sweep?.hits??[]
  let totalPairs=0
  const timeline=rows.map((r,tick)=>{
    const active=Object.entries(r.distances).filter(([,d])=>d.pairs)
    const pairs=active.reduce((n,[,v])=>n+v.pairs,0)
    totalPairs+=pairs
    const nextPairs=hits.filter(h=>h.tick===tick).reduce((n,h)=>n+h.count,0)
    return {tick,pairs,nextPairs:sweep?nextPairs:null,active:active.map(([k])=>k),
      holder:forward.giver.frames[tick].state,receiver:forward.receiver.frames[tick].state,
      hands:forward.hands.frames[tick].state,holdGap:interrupted.includes(tick),
      afterRelease:returns.includes(tick),reportedContact:r.reportedContact}
  })
  const issues=[]
  if(totalPairs)issues.push('intersection')
  if(hits.length)issues.push('intervalIntersection')
  if(!sweep)issues.push('missingSweep')
  if(!bounded)issues.push('missingIntervals')
  if(bounded?.unresolved.length||roles.some(r=>forward[r].unknown.length))issues.push('uncertain')
  if(bounded?.hidden.length)issues.push('betweenFrames')
  if(broken.length)issues.push('holdGap')
  if(held.at(-1).near!==true||!firstClear||firstClear.tick!==end)issues.push('releaseTiming')
  if(returns.length)issues.push('settleReturn')
  if(!cue.missOnPurpose)issues.push('handoffNeedsOwnershipCheck')
  if(cue.missOnPurpose&&forward.receiver.near.length)issues.push('receiverNear')
  if(forward.hands.near.length)issues.push('handsNear')
  const collisionStatus=totalPairs||hits.length?'intersection':sweep?'linearClear':'unknown'
  const releaseWindow=bounded?.transitions.find(v=>v.tick===end-1&&v.role==='giver'&&v.limit==='exit'&&!v.down)??null
  return {schema:'cine/release-audit@1',copy:data.copy,policy:opts,direction,
    status:totalPairs||hits.length?'blocked':issues.length?'review':'withinTolerance',
    collisionStatus,totalPairs,intervalPairs:sweep?hits.reduce((n,h)=>n+h.count,0):null,issues,
    holdGaps:broken,returns:groups(returns),geometricReturns:groups(geometricReturns),
    authoredRelease:end,firstClear:firstClear?.tick??null,releaseWindow,
    firstGap:peek(forward.giver,'leave'),playback,timeline,bounded}
}

// The caller must keep this binding outside the supplied files. The digest of
// the current editable package must be computed independently by the host.
export async function verifiedAudit(binding,currentCopy,evidenceBytes,intervalBytes=null,direction=1) {
  const expected=structuredClone(binding)
  need(currentCopy===expected.copy&&hash(currentCopy),'作品已变更')
  async function parse(data,expectedHash) {
    need(data instanceof Uint8Array&&hash(expectedHash),'缺少摘要或证据')
    const bytes=Uint8Array.from(data)
    const sha=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
    need(Array.from(sha,n=>n.toString(16).padStart(2,'0')).join('')===expectedHash,'证据已变更')
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  }
  const data=await parse(evidenceBytes,expected.evidence)
  const intervals=intervalBytes?await parse(intervalBytes,expected.intervals):null
  need((expected.intervals===null)===(intervals===null)&&data.copy===currentCopy&&
    data.vertices===expected.vertices&&data.states===expected.states&&data.fps===expected.fps&&
    data.duration===expected.duration,'作品与证据不匹配')
  return auditRelease(data,{intervals,direction})
}
