import { add, sub, mul, dot, norm, cross } from '../contact.mjs'
import { check, vector, scalar, named } from '../material.mjs'

const zero=()=>[0,0,0]

function unit(q) {
  const len=Math.hypot(...q)
  check(Number.isFinite(len) && len>1e-12,'bad coupling rotation')
  return q.map(v=>v/len)
}

// 世界转角左乘 xyzw 四元数。球体惯量与方向无关。
function turn(q,angle) {
  const a=norm(angle)
  if (!a) return q
  const r=mul(angle,Math.sin(0.5*a)/a), c=Math.cos(0.5*a)
  return unit([...add(add(mul(q,c),mul(r,q[3])),cross(r,q)),c*q[3]-dot(r,q)])
}
function arm(q,offset) {
  const v=mul(cross(q,offset),2)
  return add(offset,add(mul(v,q[3]),cross(q,v)))
}

function sphere(spec) {
  const mass=scalar(spec.mass,1e-8), radius=scalar(spec.radius,1e-6)
  return {id:spec.id,mass,radius,inv:1/mass,invI:2.5/(mass*radius*radius),
    position:vector(spec.position),rotation:unit(vector(spec.rotation??[0,0,0,1],4)),
    velocity:vector(spec.velocity??zero()),angularVelocity:vector(spec.angularVelocity??zero())}
}

// 球铰约束 x - (p + r) = 0。对均质实心球，三维有效逆质量矩阵为
// (w + invI |r|²) Id - invI r rᵀ，沿 r 与垂直 r 的分量可一起解析求解。
function attach(link,h) {
  const {item,index,body:b,offset,lambda}=link
  const x=item.x[index], inv=item.inv[index], r=arm(b.rotation,offset)
  const alpha=link.compliance/(h*h), w=inv+b.inv+alpha
  const rhs=sub(sub(add(b.position,r),x),mul(lambda,alpha))
  const delta=mul(add(rhs,mul(r,b.invI*dot(r,rhs)/w)),1/(w+b.invI*dot(r,r)))
  link.lambda=add(lambda,delta)
  item.x[index]=add(x,mul(delta,inv))
  b.position=sub(b.position,mul(delta,b.inv))
  const angle=mul(cross(r,delta),-b.invI)
  b.rotation=turn(b.rotation,angle)
  b.angularVelocity=add(b.angularVelocity,mul(angle,1/h))
}

function readBody({id,position,rotation,velocity,angularVelocity,mass,radius}) {
  return {id,mass,radius,position:position.slice(),rotation:rotation.slice(),
    velocity:velocity.slice(),angularVelocity:angularVelocity.slice()}
}

export function createCoupling(config,items) {
  const {coupling={},groundY=null}=config
  const {bodies:specs=[],attachments=[],enabled=true}=coupling
  check(typeof enabled==='boolean' && Array.isArray(specs) && Array.isArray(attachments),'invalid coupling')
  check(groundY==null || Number.isFinite(groundY),'invalid coupling ground')
  const bodies=specs.map(sphere), rigid=named(bodies), soft=named(items)
  const occupied=new Set()
  const links=attachments.map(({item:id,index,body:key,offset,compliance})=>{
    const item=soft.get(id), body=rigid.get(key)
    check(item && body,'unknown coupling item or body')
    check(Number.isInteger(index) && index>=0 && index<item.x.length,'invalid attachment index')
    check(item.inv[index]>0,'attachment overlaps fixed pin')
    check(!occupied.has(id+'/'+index),'duplicate attachment')
    occupied.add(id+'/'+index)
    return {item,index,body,offset:vector(offset??zero()),compliance:scalar(compliance??0)}
  })
  const signature=JSON.stringify([coupling,groundY,links.map(l=>l.item.inv[l.index])])
  let peakForce=0

  function begin(frame) {
    peakForce=0
    for (const l of links) l.impulse=zero()
  }
  begin()

  function predict(h,gravity) {
    for (const b of bodies) {
      b.old=b.position
      b.position=add(b.old,mul(add(b.velocity,mul(gravity,h)),h))
      b.rotation=turn(b.rotation,mul(b.angularVelocity,h))
      b.support=0
    }
    for (const l of links) l.lambda=zero()
  }

  function project(h) {
    if (enabled) for (const l of links) attach(l,h)
    if (groundY!=null) for (const b of bodies) {
      // 累计非负支撑位移，拉起球体时可撤去本子步早先的地面修正。
      const dy=Math.max(-b.support,groundY+b.radius-b.position[1])
      b.position[1]+=dy
      b.support+=dy
    }
  }

  function finish(h) {
    for (const b of bodies) {
      b.velocity=mul(sub(b.position,b.old),1/h)
      check(b.velocity.every(Number.isFinite) && b.angularVelocity.every(Number.isFinite),
        'coupling diverged at '+b.id)
    }
    if (enabled) for (const l of links) {
      peakForce=Math.max(peakForce,norm(l.lambda)/(h*h))
      l.impulse=sub(l.impulse,mul(l.lambda,1/h))
    }
  }

  function output() {
    let maxError=0
    const readings=links.map(({item,index,body,offset,impulse})=>{
      const anchor=add(body.position,arm(body.rotation,offset))
      const gap=norm(sub(item.x[index],anchor))
      if (enabled) maxError=Math.max(maxError,gap)
      return {item:item.id,index,body:body.id,anchor,gap,impulse:impulse.slice()}
    })
    return {bodies:bodies.map(readBody),metrics:{enabled,maxError,peakForce,attachments:readings}}
  }

  // 在帧边界保存。粒子由宿主同步存取，下一子步重新预测 old、support、lambda。
  function snapshot() {
    return {version:1,signature,bodies:bodies.map(readBody),peakForce,impulses:links.map(l=>l.impulse.slice())}
  }
  function restore(state) {
    check(state?.version===1 && state.signature===signature && state.bodies?.length===bodies.length &&
      state.impulses?.length===links.length,'incompatible coupling snapshot')
    const saved=bodies.map((b,i)=>{
      const s=state.bodies[i]
      check(b.id===s.id && b.mass===s.mass && b.radius===s.radius,'invalid coupling body state')
      const rotation=vector(s.rotation,4)
      check(Math.abs(Math.hypot(...rotation)-1)<1e-10,'invalid saved rotation')
      return {position:vector(s.position),rotation,velocity:vector(s.velocity),angularVelocity:vector(s.angularVelocity)}
    })
    const impulses=links.map((_,i)=>vector(state.impulses[i]))
    peakForce=scalar(state.peakForce)
    bodies.forEach((b,i)=>Object.assign(b,saved[i]))
    links.forEach((l,i)=>{l.impulse=impulses[i]})
  }
  return {begin,predict,project,finish,output,snapshot,restore}
}
