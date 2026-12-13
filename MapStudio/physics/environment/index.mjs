import { field, positive } from './fields.mjs'
import {createTransfer} from './transfer.mjs'
import {createSpray} from './spray.mjs'
import {createFlex} from './flex.mjs'
import {createZones} from './zones.mjs'

function idOf(id) {
  if(typeof id!=='string'||!id.trim()) throw TypeError('id must be a non-empty string')
  return id
}
function byId(list) {
  const map=new Map()
  for(const item of list) {
    if(map.has(idOf(item.id))) throw RangeError('duplicate id '+item.id)
    map.set(item.id,item)
  }
  return map
}
function vec(v,n=3) {
  if((!Array.isArray(v)&&!ArrayBuffer.isView(v)) || v.length!==n || !v.every(Number.isFinite))
    throw TypeError('expected a finite '+n+'-vector')
  return [...v]
}
const sub=(a,b)=>a.map((v,i)=>v-b[i])
const mix=(a,b,t)=>t===1 ? b : a.map((v,i)=>v+(b[i]-v)*t)
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]

function pose(probe,actors,bodies) {
  const {actor,body,joint,toe,offset}=probe
  if(actor) {
    const joints=actors.get(actor)?.joints
    if(!joints || !Object.hasOwn(joints,joint) || joints[joint]==null) return
    const add=v=>vec(v).map((s,k)=>s+offset[k])
    const a=add(joints[joint])
    return {a,b:toe && joints[toe]!=null?add(joints[toe]):a}
  }
  const rigid=bodies.get(body)
  if(!rigid) return
  const center=vec(rigid.position)
  const q=vec(rigid.rotation??[0,0,0,1],4)
  const magnitude=positive(Math.hypot(...q),'rotation')
  const rotation=q.map(s=>s/magnitude)
  const t=cross(rotation,offset)
  const a=cross(rotation,t).map((s,i)=>center[i]+offset[i]+2*(s+rotation[3]*t[i]))
  return {a,b:a}
}

export function createSystem(config={}) {
  const {surfaces=[],probes=[],gravity=9.81,fields=false,transfer,spray,flex,zones}=structuredClone(config)
  positive(gravity,'gravity')
  const grids=[...byId(surfaces).values()].map(s=>field(s,gravity))
  const bindings=byId(probes)
  for(const p of probes) {
    if((p.body!=null)===(p.actor!=null)) throw TypeError('choose actor or body')
    if(p.actor!=null) {
      idOf(p.actor); idOf(p.joint)
      if(p.toe!=null) idOf(p.toe)
    } else idOf(p.body)
    p.offset=vec(p.offset??[0,0,0])
    positive(p.radius,'radius')
    p.load=positive(p.load??0,'load',true)
    if(p.mass!=null) positive(p.mass,'mass')
    if(p.surfaces!=null && (!Array.isArray(p.surfaces)||p.surfaces.some(id=>!grids.some(g=>g.id===id))))
      throw TypeError('invalid surface selection')
  }
  const key=JSON.stringify({surfaces,probes,gravity,transfer,spray,flex,zones})
  const layers=[]
  if(transfer) layers.push(['transfer',createTransfer({...transfer,probes})])
  if(spray) layers.push(['spray',createSpray({gravity,...spray})])
  if(flex) layers.push(['flex',createFlex(flex)])
  if(zones) layers.push(['zones',createZones(zones)])
  // Reject dangling references while the editor can still reject the candidate take.
  const receivers=byId([...surfaces,...(transfer?.receivers??[])])
  for(const m of transfer?.media??[]) {
    for(const id of [...m.sources,...m.targets,...(m.wash??[])])
      if(!receivers.has(id)) throw RangeError('unknown material surface '+id)
  }
  for(const m of spray?.materials??[]) if(!grids.some(g=>g.id===m.surface))
    throw RangeError('unknown spray surface '+m.surface)
  for(const group of [transfer?.media,flex?.elements,zones]) if(group)
    for(const item of group) for(const id of item.probes??[])
      if(!bindings.has(id)) throw RangeError('unknown probe '+id)
  const pairs=grids.map(g=>probes.filter(p=>!p.surfaces||p.surfaces.includes(g.id)))
  let previous=new Map(), active=new Set(), lastTick=null

  function step(frame) {
    const {tick,dt}=frame
    if(!Number.isSafeInteger(tick)||tick<0||(lastTick!==null&&tick<=lastTick))
      throw RangeError('advance tick or restore an earlier snapshot')
    positive(dt,'dt')
    const actors=byId(frame.actors??[]), bodies=byId(frame.bodies??[])
    const next=new Map(), paths=new Map()
    for(const p of probes) {
      const to=pose(p,actors,bodies)
      if(!to) continue
      const from=previous.get(p.id)??to
      const velocity=sub(to.a,from.a).map(s=>s/dt)
      const travel=Math.max(Math.hypot(...sub(to.a,from.a)),Math.hypot(...sub(to.b,from.b)))
      next.set(p.id,to)
      paths.set(p.id,{from,to,velocity,travel})
    }
    const steps=grids.map((g,i)=>{
      let count=Math.max(1,Math.ceil(dt/g.maxDt))
      for(const probe of pairs[i]) {
        const path=paths.get(probe.id)
        if(path) count=Math.max(count,Math.ceil(path.travel/(0.65*Math.min(probe.radius,g.spacing))))
      }
      if(count>512) throw RangeError('subdivide motion or restart from a cut')
      return count
    })
    const contacts=[],measuredImpulses=[],impulses=[],events=[]
    for(let i=0;i<grids.length;i++) {
      const g=grids[i], count=steps[i], h=dt/count
      const sources=pairs[i].map(probe=>({
        probe,path:paths.get(probe.id),key:JSON.stringify([g.id,probe.id]),impulse:[0,0,0],
        who:{probe:probe.id,surface:g.id,kind:g.kind,...(probe.actor?{actor:probe.actor,joint:probe.joint}:{body:probe.body})}
      }))
      for(let j=1;j<=count;j++) {
        for(const s of sources) {
          const {who,path,probe,key}=s
          let sample, position
          if(path) {
            const {from,to,velocity}=path
            position=mix(from.a,to.a,j/count)
            sample=g.contact({probe,velocity,a:position,b:mix(from.b,to.b,j/count),old:mix(from.a,to.a,(j-1)/count)})
          }
          if(!!sample!==active.has(key)) {
            const phase=sample?'enter':'exit'
            events.push({type:'environment.'+g.kind+'.'+phase,tick,phase,...who,
              alpha:path?j/count:0,position:[...(position??previous.get(probe.id).a)]})
            if(sample) active.add(key)
            else active.delete(key)
          }
          if(!sample) continue
          if(sample.force) for(let k=0;k<3;k++) s.impulse[k]+=sample.force[k]*h
          if(j===count) {
            const {dragCoefficient,...measurement}=sample
            contacts.push({...who,position:[...position],...measurement})
            // Feedback is applied at the next tick. Use end-of-frame buoyancy; do not
            // re-apply historical drag after a crossing. Integrate dv/dt = -k |v| v
            // exactly for constant wetted area, with the probe's share of body mass.
            if(who.body && sample.force) {
              const mass=probe.mass??bodies.get(who.body).mass
              const dragStep=dt*dragCoefficient
              const factor=mass>0 && Number.isFinite(mass)?dragStep/(1+dragStep/mass):dragStep
              const impulse=path.velocity.map((v,k)=>(k===1?sample.buoyancy*dt:0)-v*factor)
              impulses.push({...who,position:[...position],impulse})
            }
          }
        }
        g.advance(h)
      }
      for(const s of sources) if(s.impulse.some(x=>x!==0))
        measuredImpulses.push({...s.who,impulse:s.impulse,position:[...s.path.to.a]})
    }
    previous=next
    lastTick=tick
    events.sort((a,b)=>a.alpha-b.alpha)
    const environment={contacts,measuredImpulses,impulses,surfaces:grids.map(g=>g.output(fields))}
    if(layers.length) {
      const tracked=probes.filter(p=>paths.has(p.id)).map(p=>{
        const {from,to,velocity}=paths.get(p.id)
        return {...p,position:to.a,previous:from.a,velocity}
      })
      const input={...environment,events:[...events],probes:tracked,
        velocities:Object.fromEntries(tracked.map(p=>[p.id,p.velocity]))}
      for(const [name,layer] of layers) {
        const out=layer.step(frame,input)
        environment[name]=name==='zones'?out.zones:out
        if(out.events) events.push(...out.events)
      }
      events.sort((a,b)=>a.alpha-b.alpha)
    }
    return {events,channels:{environment}}
  }

  function snapshot() {
    return {key,lastTick,previous:structuredClone([...previous]),active:[...active],
      layers:Object.fromEntries(layers.map(([name,layer])=>[name,layer.snapshot()])),
      fields:grids.map(g=>Object.fromEntries(Object.entries(g.state).map(([k,v])=>[k,Array.from(v)])))}
  }
  function restore(saved) {
    if(saved?.key!==key) throw RangeError('snapshot configuration mismatch')
    const {previous:poses,active:ids,fields:arrays,lastTick:tick}=structuredClone(saved)
    if(tick!==null&&(!Number.isSafeInteger(tick)||tick<0)) throw RangeError('invalid saved tick')
    const inputs=new Map(poses), touching=new Set(ids)
    for(const {a,b} of inputs.values()) {vec(a);vec(b)}
    for(const id of touching) {
      const [surface,probe]=JSON.parse(id)
      if(!inputs.has(probe)||!grids.some(g=>g.id===surface)) throw RangeError('invalid saved contact')
    }
    const copies=[]
    grids.forEach((g,i)=>{
      for(const [name,dest] of Object.entries(g.state)) copies.push([dest,vec(arrays[i][name],dest.length)])
    })
    if(layers.length) {
      const prior=layers.map(([,layer])=>layer.snapshot())
      try { for(const [name,layer] of layers) layer.restore(saved.layers[name]) }
      catch(error) {
        layers.forEach(([,layer],i)=>layer.restore(prior[i]))
        throw error
      }
    }
    for(const [dest,data] of copies) dest.set(data)
    previous=inputs
    active=touching
    lastTick=tick
  }
  return {step,snapshot,restore,readFields:()=>grids.map(g=>g.output(true))}
}

// Feed to the next rigid frame. Actor feedback stays observational.
export function rigidImpulses(environment) {
  return environment.impulses.filter(c=>c.body).map(c=>({
    type:'rigid.impulse',body:c.body,impulse:[...c.impulse],point:[...c.position]
  }))
}
