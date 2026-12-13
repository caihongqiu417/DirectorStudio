import { add, sub, mul, norm, mix, cross, contacts } from './contact.mjs'
import { material, solveLinks, measure, named, vector, check, scalar } from './material.mjs'
import { createContacts as defaultContacts } from './self/index.mjs'
import { createCoupling as defaultCoupling } from './couple/index.mjs'

function transform(body,v) {
  const q=vector(body.rotation??[0,0,0,1],4)
  const len=Math.hypot(...q)
  check(len>1e-10,'zero rotation')
  const axis=mul(q,1/len), t=mul(cross(axis,v),2)
  return add(vector(body.position),add(v,add(mul(t,q[3]/len),cross(axis,t))))
}

function resolve(frame,specs,items) {
  const bodies=named(frame.bodies??[]), actors=named(frame.actors??[])
  const joint=(s,name)=>vector(actors.get(s.actor)?.joints?.[name])
  function locate(s,pos,key) {
    check(s.actor==null || s.body==null,'ambiguous binding')
    const v=vector(pos??[0,0,0])
    if (s.actor!=null) return add(joint(s,key),v)
    if (s.body==null) return v
    check(bodies.has(s.body),'missing body '+s.body)
    return transform(bodies.get(s.body),v)
  }
  const obstacles=specs.map(s=>{
    const a=locate(s,s.a,s.jointA)
    const b=s.jointB!=null || s.b!=null ? locate(s,s.b,s.jointB??s.jointA) : a
    return {id:s.id,a,b,radius:s.radius}
  })
  const targets=items.map(item=>item.pins.map(p=>{
    if (p.actor==null && p.body==null) return vector(p.position??item.rest[p.index])
    const a=locate(p,p.offset,p.joint)
    if (p.jointB==null) return a
    check(p.actor!=null && p.blend>=0 && p.blend<=1,'invalid joint blend')
    return mix(a,locate(p,p.offset,p.jointB),p.blend)
  }))
  return {targets,obstacles}
}

function countSteps(items,prev,next,dt,hz,maxSteps) {
  let movement=0, speed=0, size=Infinity
  for (let i=0;i<next.obstacles.length;i++) {
    const c=next.obstacles[i], p=prev[i]
    size=Math.min(size,c.radius)
    movement=Math.max(movement,norm(sub(c.a,p.a)),norm(sub(c.b,p.b)))
  }
  items.forEach((m,j)=>{
    m.pins.forEach(({index},i)=>{
      movement=Math.max(movement,norm(sub(next.targets[j][i],m.x[index])))
    })
    for (let i=0;i<m.x.length;i++) if (m.inv[i]) speed=Math.max(speed,norm(m.v[i]))
  })
  const wanted=Math.ceil(Math.max(dt*hz,(movement+speed*dt)/(0.45*size)))
  return {substeps:Math.min(maxSteps,wanted),limited:wanted>maxSteps}
}

function predict(m,gravity,h,starts,targets,t) {
  m.old=m.x.slice()
  const drag=Math.exp(-m.damping*h)
  for (let i=0;i<m.x.length;i++) {
    if (m.inv[i]) m.x[i]=add(m.x[i],mul(add(m.v[i],mul(gravity,h)),h*drag))
  }
  m.pins.forEach(({index},i)=>{m.x[index]=mix(starts[index],targets[i],t)})
  for (const l of m.links) l.lambda=0
}

function finish(m,h) {
  for (let i=0;i<m.x.length;i++) {
    m.v[i]=mul(sub(m.x[i],m.old[i]),1/h)
    if (!m.v[i].every(Number.isFinite)) throw new Error('cloth: diverged at '+m.id+' vertex '+i)
  }
}

export function createSystem(config={},extensions={}) {
  const data=structuredClone(config), signature=JSON.stringify(data)
  const {items:specs=[],colliders=[],groundY=null,iterations=4,maxSteps=64,hz=240}=data
  const gravity=vector(data.gravity??[0,-9.81,0])
  check(groundY==null || Number.isFinite(groundY),'invalid ground')
  check([iterations,maxSteps].every(v=>Number.isInteger(v) && v>=1),'invalid solve count')
  scalar(hz,1)
  named(specs); named(colliders)
  for (const c of colliders) scalar(c.radius,1e-6)
  const items=specs.map(material)
  const {createContacts=defaultContacts,createCoupling=defaultCoupling}=extensions
  const options=data.selfCollision===true ? {} : data.selfCollision
  const self=options ? createContacts(specs,options) : null
  const pair=data.coupling ? createCoupling(data,items) : null
  let previous=null
  function step(frame) {
    const dt=scalar(frame.dt,1e-9), next=resolve(frame,colliders,items)
    const prev=previous??next.obstacles
    const stats=countSteps(items,prev,next,dt,hz,maxSteps)
    const {substeps}=stats, h=dt/substeps
    const starts=items.map(m=>m.x.slice())
    for (const m of items) m.hits.clear()
    pair?.begin(frame)
    let obstacles=prev
    for (let k=1;k<=substeps;k++) {
      const t=k/substeps
      obstacles=next.obstacles.map((c,i)=>({
        ...c,prevA:obstacles[i].a,prevB:obstacles[i].b,
        a:mix(prev[i].a,c.a,t),b:mix(prev[i].b,c.b,t)
      }))
      // 跨物件约束必须看到同一时刻的位置。所有修正完成之后再恢复速度。
      items.forEach((m,i)=>predict(m,gravity,h,starts[i],next.targets[i],t))
      pair?.predict(h,gravity)
      for (let j=0;j<iterations;j++) {
        for (const m of items) {
          solveLinks(m,h,(k*iterations+j)%2)
          contacts(m,obstacles,groundY)
        }
        self?.project(items,h)
        pair?.project(h)
      }
      for (const m of items) finish(m,h)
      pair?.finish(h)
    }
    previous=next.obstacles
    const outputs=items.map((m,i)=>{
      const metrics=measure(m,next.targets[i],h)
      contacts(m,obstacles,groundY,metrics)
      return {id:m.id,kind:m.kind,radius:m.radius,vertices:m.x.map(p=>p.slice()),
        triangles:m.kind==='cloth' ? m.faces.map(f=>f.slice()) : [],metrics}
    })
    const cloth={...stats,items:outputs}
    if (self) cloth.selfCollision=structuredClone(self.measure(items))
    const delta={channels:{cloth}}
    if (pair) {
      const {bodies,metrics}=structuredClone(pair.output())
      delta.bodies=bodies
      cloth.coupling=metrics
    }
    return delta
  }
  function snapshot() {
    return structuredClone({version:1,signature,previous,items:items.map(({id,x,v})=>({id,x,v})),
      ...(pair && {coupling:pair.snapshot()})})
  }
  function restore(state) {
    check(state?.version===1 && state.signature===signature,'incompatible snapshot')
    check(state.items.length===items.length,'bad snapshot length')
    const obstacles=state.previous
    if (obstacles!==null) {
      check(obstacles.length===colliders.length,'missing collider state')
      obstacles.forEach((c,i)=>{
        check(c.id===colliders[i].id && c.radius===colliders[i].radius,'bad collider state')
        vector(c.a); vector(c.b)
      })
    }
    const reset=items.map((m,i)=>{
      const {id,x,v}=state.items[i]
      check(id===m.id && x.length===m.x.length && v.length===x.length,'bad vertex state')
      return {x:x.map(p=>vector(p)),v:v.map(p=>vector(p))}
    })
    pair?.restore(structuredClone(state.coupling))
    previous=structuredClone(obstacles)
    items.forEach((m,i)=>Object.assign(m,reset[i]))
  }
  return {step,snapshot,restore}
}
