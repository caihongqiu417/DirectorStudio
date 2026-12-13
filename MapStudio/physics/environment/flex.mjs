// One bending mode in the plane perpendicular to each fixed rest direction.
// Sphere contacts constrain that mode only. No force is sent to a tracked source.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const add=(a,b,t=1)=>[a[0]+b[0]*t,a[1]+b[1]*t,a[2]+b[2]*t]
const mul=(a,t)=>[a[0]*t,a[1]*t,a[2]*t]
const length=a=>Math.hypot(...a)
const norm=(a,fallback)=>length(a)>1e-12?mul(a,1/length(a)):fallback
const tangent=(a,u)=>add(a,u,-dot(a,u))
const limit=(a,max)=>length(a)>max?mul(a,max/length(a)):a
const vector=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)
const positive=x=>Number.isFinite(x)&&x>0
const validId=x=>typeof x==='string'&&!!x.trim()
const check=(v,key)=>{if(!v) throw RangeError('flex: invalid '+key)}
const bound=x=>Number.isFinite(x)&&x>=0&&x<=1

function prepare({id,anchor,tip,radius=.025,segments=4,curvature=.75,frequency=2,
  damping=.35,maxAngle=1.25,probes}) {
  check(validId(id)&&vector(anchor)&&vector(tip),'id or endpoints')
  const axis=add(tip,anchor,-1),span=length(axis)
  check(positive(span)&&positive(radius)&&Number.isInteger(segments)&&segments>=1&&segments<=32,'geometry')
  check(positive(frequency)&&bound(curvature)&&bound(damping)&&positive(maxAngle)&&maxAngle<=Math.PI/2,'response')
  check(probes===undefined||Array.isArray(probes)&&probes.every(validId),'probe filter')
  const u=mul(axis,1/span)
  const side=norm(tangent(Math.abs(u[0])<.8?[1,0,0]:[0,0,1],u))
  const weights=Array.from({length:segments},(_,i)=>1-curvature*(1-(i+1)/segments))
  return {id,anchor,tip,radius,span,u,side,weights,ds:span/segments,w:2*Math.PI*frequency,
    damping,maxAngle,probes}
}

function geometry(e,bend) {
  const angle=length(bend),side=norm(bend,e.side)
  const points=[[...e.anchor]]
  for(const weight of e.weights) {
    const a=weight*angle
    const axis=add(mul(e.u,Math.cos(a)),side,Math.sin(a))
    points.push(add(points.at(-1),axis,e.ds))
  }
  if(angle===0) points[points.length-1]=[...e.tip]
  return {angle,side,points}
}

function tipRotation({u:[x,y,z]},{angle,side:[a,b,c]}) {
  const t=Math.sin(angle/2)
  return [(y*c-z*b)*t,(z*a-x*c)*t,(x*b-y*a)*t,Math.cos(angle/2)]
}

function closest(points,p) {
  let best=Infinity,delta,s
  for(let i=1;i<points.length;i++) {
    const a=points[i-1], d=add(points[i],a,-1), r=add(p,a,-1)
    const d2=dot(d,d)
    const t=d2?Math.max(0,Math.min(1,dot(d,r)/d2)):0
    const gap=add(mul(d,t),r,-1), q=dot(gap,gap)
    if(q<best) { best=q; delta=gap; s=i-1+t }
  }
  return {distance:Math.sqrt(best),delta,s}
}

// Exact angular derivative of the nearest point projected onto the contact normal.
function gradient(e,{side,angle},s,n) {
  let axial=0,radial=0,swivel=0
  for(let i=0;i<s;i++) {
    const w=e.weights[i], t=w*angle, ds=e.ds*Math.min(1,s-i)
    axial-=ds*w*Math.sin(t)
    radial+=ds*w*Math.cos(t)
    swivel+=ds*(angle>1e-9?Math.sin(t)/angle:w)
  }
  const a=tangent(n,e.u)
  return add(mul(a,swivel),side,axial*dot(e.u,n)+(radial-swivel)*dot(side,n))
}

// Closed form for b'' + 2 ζ ω b' + ω² b = 0, including the critical case.
function advance(e,state,dt) {
  const {bend,rate}=state
  const z=e.damping*e.w, w=e.w*Math.sqrt(1-e.damping**2)
  const decay=Math.exp(-z*dt), c=decay*Math.cos(w*dt), s=decay*(w?Math.sin(w*dt)/w:dt)
  state.bend=add(mul(bend,c+z*s),rate,s)
  state.rate=add(mul(rate,c-z*s),bend,-(e.w**2)*s)
  constrain(e,state)
}

function constrain(e,state) {
  state.bend=limit(tangent(state.bend,e.u),e.maxAngle)
  state.rate=limit(tangent(state.rate,e.u),e.maxAngle*e.w)
  if(length(state.bend)>=e.maxAngle-1e-10 && dot(state.rate,state.bend)>0)
    state.rate=tangent(state.rate,norm(state.bend,e.side))
}

function resolve(e,state,shape,path,center,hit) {
  const {distance,delta,s}=closest(shape.points,center)
  const depth=e.radius+path.radius-distance
  if(depth < -1e-7) return shape
  hit.add(path.id)
  if(depth<=0||s===0) return shape
  const normal=norm(delta,norm(tangent(path.velocity,e.u),shape.side))
  const g=gradient(e,shape,s,normal), g2=dot(g,g)
  if(g2<1e-12*e.span**2) return shape
  state.bend=add(state.bend,g,Math.min(depth/g2,.3/Math.sqrt(g2)))
  const closing=dot(path.velocity,normal)-dot(state.rate,g)
  if(closing>0) state.rate=add(state.rate,g,closing/g2)
  constrain(e,state)
  return geometry(e,state.bend)
}

function simulate(e,state,paths,tick,dt,events) {
  const nearby=paths.filter(p=>(!e.probes||e.probes.includes(p.id)) &&
    closest([p.from,p.to],e.anchor).distance<=e.span+e.radius+p.radius)
  let steps=Math.max(1,Math.ceil(dt*e.w*3))
  for(const p of nearby) steps=Math.max(steps,Math.ceil(2*p.travel/(e.radius+p.radius)))
  const count=Math.min(512,steps)
  let shape,residual=0
  const was=new Set(state.contacts)
  for(const probe of was) if(!paths.some(p=>p.id===probe)) {
    events.push({type:'flex.exit',element:e.id,probe,tick,alpha:0})
    was.delete(probe)
  }
  for(let j=1;j<=count;j++) {
    advance(e,state,dt/count)
    shape=geometry(e,state.bend)
    const hit=new Set(), alpha=j/count
    const centers=nearby.map(p=>j===count?p.to:add(p.from,p.motion,alpha))
    for(let pass=0;pass<3;pass++) {
      const before=shape
      for(let i=0;i<nearby.length;i++) shape=resolve(e,state,shape,nearby[i],centers[i],hit)
      if(shape===before) break
    }
    for(const probe of hit) if(!was.has(probe)) {
      was.add(probe)
      events.push({type:'flex.enter',element:e.id,probe,tick,alpha})
    }
    for(const probe of was) if(!hit.has(probe)) {
      was.delete(probe)
      events.push({type:'flex.exit',element:e.id,probe,tick,alpha})
    }
  }
  state.contacts=[...was]
  for(const p of nearby) residual=Math.max(residual,e.radius+p.radius-closest(shape.points,p.to).distance)
  const tip=shape.points.at(-1)
  return {id:e.id,anchor:[...e.anchor],tip:[...tip],points:shape.points,angle:shape.angle,rotation:tipRotation(e,shape),
    offset:length(add(tip,e.tip,-1)),contacts:[...state.contacts],residual,undersampled:steps>count}
}

export function createFlex({elements=[]}={}) {
  const items=structuredClone(elements).map(prepare)
  check(new Set(items.map(e=>e.id)).size===items.length,'duplicate element')
  const key=JSON.stringify(items)
  let states=items.map(()=>({bend:[0,0,0],rate:[0,0,0],contacts:[]}))
  let previous=new Map(),lastTick=null
  function step({tick,dt},{probes=[]}={}) {
    check(Number.isSafeInteger(tick)&&tick>=0&&(lastTick===null||tick>lastTick)&&positive(dt),'clock')
    const next=new Map(),events=[]
    const paths=probes.map(({id,position,radius,velocity})=>{
      check(validId(id)&&!next.has(id)&&vector(position)&&positive(radius),'probe')
      const to=[...position], from=previous.get(id)??to, motion=add(to,from,-1)
      const speed=previous.has(id)?mul(motion,1/dt):vector(velocity)?[...velocity]:[0,0,0]
      next.set(id,to)
      return {id,from,to,motion,velocity:speed,travel:length(motion),radius}
    }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
    const output=items.map((e,i)=>simulate(e,states[i],paths,tick,dt,events))
    previous=next
    lastTick=tick
    return {elements:output,events:events.sort((a,b)=>a.alpha-b.alpha)}
  }
  function snapshot() {
    return structuredClone({key,states,lastTick,previous:[...previous]})
  }
  function restore(saved) {
    const s=structuredClone(saved)
    check(s?.key===key && Array.isArray(s.states)&&s.states.length===items.length,'snapshot')
    check(s.lastTick===null||Number.isSafeInteger(s.lastTick)&&s.lastTick>=0,'saved tick')
    const poses=new Map(s.previous)
    for(const [id,pos] of poses) check(validId(id)&&vector(pos),'saved pose')
    for(const item of s.states)
      check(vector(item.bend)&&vector(item.rate)&&Array.isArray(item.contacts)&&
        item.contacts.every(id=>poses.has(id)),'saved element')
    states=s.states
    previous=poses
    lastTick=s.lastTick
  }
  return {step,snapshot,restore}
}
