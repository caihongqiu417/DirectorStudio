// Material carried by tracked probes and deposited onto bounded world planes.
// All quantities are relative coverages. No texture, solver or renderer dependency.
const validId=s=>typeof s==='string' && !!s.trim()
const vec=(x,n)=>Array.isArray(x) && x.length===n && x.every(Number.isFinite)
const check=(ok,name)=>{if(!ok) throw RangeError('transfer: '+name)}
const rate=(x,zero=false)=>Number.isFinite(x) && (zero?x>=0:x>0)
const ids=a=>Array.isArray(a) && a.every(validId) && new Set(a).size===a.length
const fade=(seconds,dt)=>Math.exp(-Math.LN2*dt/seconds)
const floor=1e-5
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
const shift=(a,off)=>off.map((s,i)=>s+a[i])

function endpoints(probe,actors,bodies) {
  const offset=probe.offset??[0,0,0]
  if(probe.actor!=null) {
    const joints=actors.get(probe.actor)?.joints
    const root=joints?.[probe.joint]
    if(!root) return
    const a=shift(root,offset), toe=probe.toe && joints[probe.toe]
    return [a,toe?shift(toe,offset):a]
  }
  const body=bodies.get(probe.body)
  if(!body?.position) return
  const q=body.rotation??[0,0,0,1], norm=Math.hypot(...q)
  check(rate(norm),'rotation')
  const u=q.map(v=>v/norm), t=cross(u,offset)
  const a=cross(u,t).map((v,i)=>body.position[i]+offset[i]+2*(v+u[3]*t[i]))
  return [a,a]
}

// Clip the sole axis to the horizontal receiver and height tolerance. Keep
// the cut interval so a raised toe cannot print the entire shoe.
function footprint([a,b],r,{bounds,y=0},tolerance) {
  let lo=0, hi=1
  const delta=b.map((v,i)=>v-a[i])
  const [x0,z0,x1,z1]=bounds
  const lower=[x0,y+r-tolerance,z0], upper=[x1,y+r+tolerance,z1]
  for(let i=0;i<3;i++) {
    if(!delta[i]) {
      if(a[i]<lower[i]||a[i]>upper[i]) return
    } else {
      const t0=(lower[i]-a[i])/delta[i], t1=(upper[i]-a[i])/delta[i]
      lo=Math.max(lo,Math.min(t0,t1))
      hi=Math.min(hi,Math.max(t0,t1))
      if(lo>hi) return
    }
  }
  const point=t=>[a[0]+delta[0]*t,y,a[2]+delta[2]*t]
  return {position:point(lo),end:point(hi)}
}

export function createTransfer(options={}) {
  const {probes=[],media=[],receivers=[],tolerance=.008,maxMarks=256}=structuredClone(options)
  for(const list of [probes,media,receivers]) check(Array.isArray(list)&&ids(list.map(x=>x.id)),'unique IDs')
  check(rate(tolerance,true)&&Number.isSafeInteger(maxMarks)&&maxMarks>0,'limits')
  for(const p of probes) {
    check(rate(p.radius)&&vec(p.offset??[0,0,0],3),'probe')
    check((validId(p.body)&&p.actor==null)||(validId(p.actor)&&validId(p.joint)&&p.body==null),'binding')
  }
  for(const r of receivers) {
    check(vec(r.bounds,4)&&r.bounds[2]>r.bounds[0]&&r.bounds[3]>r.bounds[1]&&Number.isFinite(r.y??0),'receiver')
  }
  const materials=new Map()
  for(const input of media) {
    const m={pickupRate:12,washRate:18,carryHalfLife:7,halfLife:12,deposit:.45,wash:[],...input}
    check(ids(m.sources)&&ids(m.wash)&&ids(m.targets)&&(!m.probes||ids(m.probes)),'bindings')
    check(rate(m.pickupRate)&&rate(m.washRate)&&rate(m.carryHalfLife)&&rate(m.halfLife),'kinetics')
    check(rate(m.deposit)&&m.deposit<=1&&(m.spacing==null||rate(m.spacing)),'imprint')
    materials.set(m.id,m)
  }
  const key=JSON.stringify({probes,media,receivers,tolerance,maxMarks})
  const pairs=probes.flatMap(p=>[...materials.values()].filter(m=>!m.probes||m.probes.includes(p.id)).map(m=>[p,m]))
  let tick=null,marks=[],slots=pairs.map(()=>({amount:0,anchor:null}))
  function step(frame,environment) {
    const {dt}=frame
    check(rate(dt)&&Number.isSafeInteger(frame.tick)&&frame.tick>=0&&(tick===null||frame.tick>tick),'frame')
    const actors=new Map((frame.actors??[]).map(a=>[a.id,a]))
    const bodies=new Map((frame.bodies??[]).map(b=>[b.id,b]))
    const surfaces=new Map(environment.surfaces.map(g=>[g.id,g]))
    const probesNow=new Map()
    for(const p of probes) {
      const points=endpoints(p,actors,bodies)
      if(!points) continue
      const strengths=new Map()
      const zones=new Map()
      for(const c of environment.contacts) {
        if(c.probe!==p.id) continue
        strengths.set(c.surface,Math.max(0,Math.min(1,c.fraction??c.strength??1)))
        const surface=surfaces.get(c.surface)
        if(surface) zones.set(c.surface,footprint(points,p.radius,surface,tolerance))
      }
      for(const r of receivers) {
        const contact=footprint(points,p.radius,r,tolerance)
        if(contact) {zones.set(r.id,contact); strengths.set(r.id,1)}
      }
      // A source may have been crossed completely between two sampled poses.
      // Edge times bound the duration but do not contain a measured peak depth.
      const crossed=new Map(), entered=new Map()
      for(const e of environment.events??[]) {
        if(e.probe!==p.id||strengths.has(e.surface)||!Number.isFinite(e.alpha)) continue
        if(e.phase==='enter') entered.set(e.surface,e.alpha)
        if(e.phase==='exit'&&entered.has(e.surface)) {
          const duration=Math.max(0,e.alpha-entered.get(e.surface))
          crossed.set(e.surface,Math.min(1,(crossed.get(e.surface)??0)+duration*.5))
          entered.delete(e.surface)
        }
      }
      probesNow.set(p.id,{strengths,zones,crossed})
    }
    tick=frame.tick
    marks=marks.filter(mark=>{
      mark.amount*=fade(materials.get(mark.medium).halfLife,dt)
      return mark.amount>=floor
    })
    const carried=[],deposits=[]
    for(let i=0;i<pairs.length;i++) {
      const [probe,m]=pairs[i], slot=slots[i], data=probesNow.get(probe.id)
      if(!data) {slot.amount=0; slot.anchor=null; continue}
      const exposure=(list,table=data.strengths)=>list.reduce((max,id)=>Math.max(max,table.get(id)??0),0)
      const washing=exposure(m.wash), picking=exposure(m.sources)
      const wash=m.washRate*(washing||(!picking&&exposure(m.wash,data.crossed)))
      const pickup=wash?0:m.pickupRate*(picking||exposure(m.sources,data.crossed))
      const k=pickup+wash+Math.LN2/m.carryHalfLife
      // Exact solution for constant contact during the sample interval.
      slot.amount+=(pickup/k-slot.amount)*(-Math.expm1(-k*dt))
      const surface=washing||picking?undefined:m.targets.find(id=>data.zones.get(id))
      if(!surface) slot.anchor=null
      else {
        const {position,end}=data.zones.get(surface)
        const a=slot.anchor, spacing=m.spacing??1.5*probe.radius
        const moved=!a||a.surface!==surface||Math.hypot(position[0]-a.x,position[2]-a.z)>=spacing
        if(moved) {
          slot.anchor={surface,x:position[0],z:position[2]}
          const amount=slot.amount*m.deposit
          if(amount>=floor) {
            slot.amount-=amount
            const mark={id:JSON.stringify([tick,probe.id,m.id]),tick,probe:probe.id,medium:m.id,
              surface,position,end,radius:probe.radius,amount}
            marks.push(mark)
            deposits.push(mark)
          }
        }
      }
      if(slot.amount>=floor) carried.push({probe:probe.id,medium:m.id,amount:slot.amount})
    }
    if(marks.length>maxMarks) marks.splice(0,marks.length-maxMarks)
    return structuredClone({marks,deposits,carried})
  }
  const snapshot=()=>structuredClone({key,tick,marks,slots})
  function restore(state) {
    check(state?.key===key,'incompatible snapshot')
    const s=structuredClone(state), unit=x=>rate(x,true)&&x<=1
    check(s.tick===null||(Number.isSafeInteger(s.tick)&&s.tick>=0),'saved tick')
    check(Array.isArray(s.slots)&&s.slots.length===pairs.length&&s.slots.every(v=>unit(v.amount)&&
      (v.anchor===null||(validId(v.anchor.surface)&&Number.isFinite(v.anchor.x)&&Number.isFinite(v.anchor.z)))),'saved probes')
    check(Array.isArray(s.marks)&&s.marks.length<=maxMarks&&s.marks.every(v=>materials.has(v.medium)
      &&unit(v.amount)&&rate(v.radius)&&vec(v.position,3)&&vec(v.end,3)),'saved marks')
    tick=s.tick
    marks=s.marks
    slots=s.slots
  }
  return {step,snapshot,restore}
}
