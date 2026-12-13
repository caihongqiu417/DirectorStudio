// World positions in metres. Rigid transforms use normalized xyzw quaternions.
export const add = (a,b) => a.map((x,i)=>x+b[i])
export const sub = (a,b) => a.map((x,i)=>x-b[i])
export const mul = (v,k) => v.map(x=>x*k)
export const dot = (a,b) => a.reduce((s,x,i)=>s+x*b[i],0)
export const dist = (a,b) => Math.hypot(...sub(a,b))
export const unit = (v,fallback=[0,0,0]) => Math.hypot(...v)>1e-10 ? mul(v,1/Math.hypot(...v)) : fallback
export const I = [0,0,0,1]
export const inv = ([x,y,z,w]) => [-x,-y,-z,w]
export const angle = (a,b) => 2*Math.acos(Math.min(1,Math.abs(dot(a,b))))
export const compose = ([x,y,z,w],[a,b,c,d]) => unit(
  [w*a+x*d+y*c-z*b, w*b+y*d+z*a-x*c, w*c+z*d+x*b-y*a, w*d-x*a-y*b-z*c], I)
const cross = ([x,y,z],[a,b,c]) => [y*c-z*b,z*a-x*c,x*b-y*a]
export function rotate(q,v) {
  const t = mul(cross(q,v),2)
  return add(v,add(mul(t,q[3]),cross(q,t)))
}
export const world = (b,p) => add(b.position,rotate(b.rotation,p))
export const local = (b,p) => rotate(inv(b.rotation),sub(p,b.position))

// Treat only explicitly marked boxes as solid blockers. View occlusion is independent.
export function blocked(a,b,box) {
  const p=local(box,a), d=sub(local(box,b),p)
  let lo=0, hi=1
  for(let i=0;i<3;i++){
    const r=box.halfExtents[i]
    if(Math.abs(d[i])<1e-10){
      if(Math.abs(p[i])>r) return false
    } else {
      const l=(-r-p[i])/d[i], h=(r-p[i])/d[i]
      lo=Math.max(lo,Math.min(l,h))
      hi=Math.min(hi,Math.max(l,h))
      if(lo>hi) return false
    }
  }
  return true
}

// FABRIK on an observed finger chain. Never stretch a segment to hide bad placement.
export function reach(points,goal) {
  const p=points.slice(), n=p.length-1
  const lengths=points.slice(1).map((v,i)=>dist(v,points[i]))
  function project(i,j) {
    const axis=unit(sub(p[i],p[j]),unit(sub(points[i],points[j])))
    p[i]=add(p[j],mul(axis,lengths[Math.min(i,j)]))
  }
  for(let pass=0;pass<12 && dist(p[n],goal)>0.00005;pass++){
    p[n]=goal
    for(let i=n-1;i>=0;i--) project(i,i+1)
    p[0]=points[0]
    for(let i=1;i<=n;i++) project(i,i-1)
  }
  return {points:p,goal,error:dist(p[n],goal)}
}

export function makeBinding(hand,body,gripId) {
  const pad=hand.pads?.[gripId]
  return {offset:local(body,hand.palm),rotation:compose(inv(body.rotation),hand.rotation),
    pad:pad?local(body,pad):null}
}

export function follow(hand,binding,gripId) {
  const rotation=compose(hand.rotation,inv(binding.rotation))
  // A palm may roll along the surface without translating the carried object.
  // Retain the initial offset while a measured point on this patch is available.
  const contact=hand.pads?.[gripId]
  if(binding.pad && contact)
    return {rotation,position:sub(contact,rotate(rotation,binding.pad))}
  return {rotation,position:sub(hand.palm,rotate(rotation,binding.offset))}
}

export function targets(hand,grip,binding,pose,weight) {
  const rotation=compose(pose.rotation,binding.rotation)
  const contact=hand.pads?.[grip.id]
  const palm=binding.pad && contact?add(hand.palm,sub(world(pose,binding.pad),contact)):world(pose,binding.offset)
  const delta=compose(rotation,inv(hand.rotation))
  const place=p=>add(palm,rotate(delta,sub(p,hand.palm)))
  const fingers={}
  for(const [digit,socket] of Object.entries(grip.fingers??{})){
    const chain=hand.fingers[digit]
    const surface=world(pose,socket.position)
    const normal=rotate(pose.rotation,unit(socket.normal??[0,0,0]))
    const radius=(hand.radii?.[digit]??0)+(hand.glove?.[digit]??0)
    const goal=add(surface,mul(normal,radius))
    if(chain?.length>=2){
      const points=chain.map(place)
      const blended=add(points.at(-1),mul(sub(goal,points.at(-1)),weight))
      fingers[digit]={...reach(points,blended),surface,target:goal}
    } else fingers[digit]={surface,target:goal,error:null}
  }
  return {palm,rotation,wrist:hand.wrist?place(hand.wrist):null,fingers}
}
