import {sub,dot,norm,hip} from './motion.mjs'

const probes=[
  ['hips',hip,.14],['chest',j=>j.Chest,.15],
  ['left',j=>j.LeftUpperArm,.065],['right',j=>j.RightUpperArm,.065]
]

// Solve |a + t(b-a)|² = (r + t(s-r))². Only entries from outside count.
// Compute the first root via the product of roots to avoid cancellation.
function entry(a,b,r,s,fps) {
  const v=sub(b,a), dr=s-r, startGap=norm(a)-r
  if (startGap<=0) return null
  const A=dot(v,v)-dr*dr, B=dot(a,v)-r*dr, C=dot(a,a)-r*r
  const disc=B*B-A*C
  if (disc < -1e-13*(B*B+Math.abs(A*C))) return null
  const root=Math.sqrt(Math.max(0,disc))
  const fraction=B<0 ? C/(root-B) : (-B-root)/A
  if (!(fraction>=0 && fraction<=1+1e-12)) return null
  const p=a.map((x,i)=>x+v[i]*fraction)
  const speed=Math.max(0,(dr-dot(v,p)/norm(p))*fps)
  const endGap=norm(b)-s
  const result={fraction:Math.min(1,fraction),startGap,endGap,sweptOnly:endGap>0,speed}
  if (dr===0) {
    const t=Math.min(1,-B/A)
    result.closest={fraction:t,value:norm(a.map((x,i)=>x+t*v[i]))-r}
    if (endGap>0) result.exitFraction=Math.min(1,(root-B)/A)
  }
  return result
}

function scan(rows,bodies,fps) {
  let min=null, skipped=0
  const entries=[]
  for (let tick=0;tick<rows.length;tick++) {
    const body=bodies[tick], prior=bodies[tick-1]
    if (!body.position) { skipped++; continue }
    for (const [probe,point,r] of probes) {
      const b=sub(point(rows[tick]),body.position), value=norm(b)-r-body.radius
      if (!min || value<min.value) min={tick,probe,value}
      if (!prior?.position) continue
      const a=sub(point(rows[tick-1]),prior.position)
      const hit=entry(a,b,r+prior.radius,r+body.radius,fps)
      if (hit) entries.push({tick,probe,...hit})
    }
  }
  return {min,entries,skipped}
}

export function spheres(take,solved,{fps,actorId,issues,contacts}) {
  return (take.config?.obstacles??[]).map(ref=>{
    const bodyId=ref.id
    const bodies=solved.map((_,i)=>({...ref,...take.bodies?.[i]?.find(o=>o.id===bodyId)}))
    for (const {position:p,radius:r} of bodies) {
      if (p!=null && (!Array.isArray(p)||p.length!==3||![0,1,2].every(k=>Number.isFinite(p[k]))||
          !Number.isFinite(r)||r<=0)) throw Error('Invalid sphere '+bodyId)
    }
    const raw=scan(take.raw,bodies,fps), adjusted=scan(solved,bodies,fps)
    for (const hit of adjusted.entries) if (hit.sweptOnly) issues.push({type:'sphereSweep',bodyId,...hit})
    const events=take.events?.filter(e=>e.actorId===actorId&&e.type==='actor.impact'&&e.bodyId===bodyId)
    // A seat can move the pre-response probes relative to raw. That internal track is not exported.
    const compared=!!events&&!contacts.some(c=>c.kind==='seat')
    if (compared) {
      const expected=new Map()
      for (const e of raw.entries) if (!expected.has(e.tick)||e.speed>expected.get(e.tick).speed) expected.set(e.tick,e)
      for (const e of events) {
        const hit=expected.get(e.tick)
        if (!hit||hit.probe!==e.probe||hit.sweptOnly!==e.sweptOnly||
            !(Math.abs(hit.fraction-e.fraction)<1e-6)||!(Math.abs(hit.speed-e.speed)<1e-5))
          issues.push({type:'impactMismatch',bodyId,tick:e.tick,probe:e.probe})
        expected.delete(e.tick)
      }
      for (const {tick,probe} of expected.values()) issues.push({type:'missingImpact',bodyId,tick,probe})
    }
    return {bodyId,raw,solved:adjusted,compared}
  })
}
