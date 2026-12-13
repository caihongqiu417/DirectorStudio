import {zero,identity,finite,positive,unit,check,vec,quat,xyz,add,mul,sub,length,
  cap,between,rotate,inv,product,rotationVector,pos,rot,mix} from './math.mjs'

function collider(R,s) {
  switch (s.type??s.kind) {
    case 'sphere': case 'ball': return R.ColliderDesc.ball(positive(s.radius))
    case 'capsule': return R.ColliderDesc.capsule(positive(s.halfHeight),positive(s.radius))
    case 'box': {
      const half=s.halfExtents??mul(finite(s.size),.5)
      return R.ColliderDesc.cuboid(...finite(half).map(positive))
    }
    default: throw new Error('Unknown collider type '+(s.type??s.kind))
  }
}

export function createBody(R,world,b,colliders) {
  const factory={fixed:R.RigidBodyDesc.fixed,static:R.RigidBodyDesc.fixed,
    kinematic:R.RigidBodyDesc.kinematicPositionBased,dynamic:R.RigidBodyDesc.dynamic}
  check(Object.hasOwn(factory,b.mode),'Invalid rigid body mode '+b.mode)
  const desc=factory[b.mode]().setTranslation(...finite(b.position??zero))
    .setRotation(quat(unit(finite(b.rotation??identity,4))))
    .setLinvel(...finite(b.velocity??b.linearVelocity??zero)).setAngvel(vec(finite(b.angularVelocity??zero)))
    .setLinearDamping(b.linearDamping??.03).setAngularDamping(b.angularDamping??.12)
    .setCanSleep(false).setCcdEnabled(b.mode==='dynamic'&&(b.ccd??true))
  if (b.proxy) desc.setGravityScale(0).setEnabled(false)
  const body=world.createRigidBody(desc)
  const parts=b.shapes??[b.shape]
  check(Array.isArray(parts)&&parts.length>0&&parts.every(Boolean),'Missing collider on '+b.id)
  const total=parts.reduce((sum,s)=>sum+positive(s.weight??1),0)
  for (const s of parts) {
    const friction=s.friction??b.friction??.6, bounce=s.restitution??b.restitution??0
    check(Number.isFinite(friction)&&friction>=0&&Number.isFinite(bounce)&&bounce>=0&&bounce<=1,
      'Invalid surface properties on '+b.id)
    const part=collider(R,s).setTranslation(...finite(s.offset??zero))
      .setRotation(quat(unit(finite(s.rotation??identity,4))))
      .setFriction(friction).setRestitution(bounce)
    if (body.isDynamic()) part.setMass(positive(b.mass??1)*(s.weight??1)/total)
    // A pair with an active filter is re-evaluated on every narrow-phase pass.
    // This applies the same contact policy to hand/prop, prop/prop and supports.
    // Recycled anchors can outlive the supporting edge of a rotating body.
    if (body.isDynamic()) part.setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS)
    const c=world.createCollider(part,body)
    colliders.set(c.handle,b.id)
  }
  return body.handle
}

export function proxyPose(p,actor) {
  const a=actor?.joints?.[p.joint], b=p.end&&actor?.joints?.[p.end]
  if (!a||p.end&&!b) return null
  const rotation=unit(finite(actor.rotations?.[p.joint]??identity,4))
  if (!p.end) return {position:add(finite(a),rotate(rotation,finite(p.offset??zero))),rotation}
  const delta=sub(finite(b),finite(a))
  if (length(delta)<1e-6) return null
  return {position:mix(a,b,.5),rotation:between([0,1,0],unit(delta)),halfHeight:length(delta)/2}
}

export function inertiaTimes(b,[x,y,z]) {
  const i=b.effectiveAngularInertia()
  return [i.m11*x+i.m12*y+i.m13*z, i.m21*x+i.m22*y+i.m23*z, i.m31*x+i.m32*y+i.m33*z]
}

// Track an authored transform with finite impulse budgets. World contacts resolve after
// the drive. A wall can hold the proxy back, and an overloaded grasp can slip.
export function follow(b,from,to,h,gravity,maxForce,maxTorque,gain=30) {
  const com=xyz(b.localCom())
  const center=p=>add(p.position,rotate(p.rotation,com))
  const dv=sub(mul(sub(center(to),center(from)),1/h),xyz(b.linvel()))
  const rate=-Math.expm1(-gain*h)/h
  const correction=mul(sub(center(from),xyz(b.worldCom())),rate)
  const change=add(dv,correction)
  const demand=b.mass()*length(sub(mul(change,1/h),gravity))
  const fraction=demand>maxForce?maxForce/demand:1
  // Gravity is integrated throughout the solver step. Counter it with a force
  // over the same interval, not a kick at the start that biases the release.
  b.applyImpulse(vec(mul(change,b.mass()*fraction)),true)
  if(gravity.some(g=>g!==0)) b.addForce(vec(mul(gravity,-b.mass()*fraction)),true)
  const delta=rotationVector(product(to.rotation,inv(from.rotation)))
  const error=rotationVector(product(from.rotation,inv(rot(b))))
  const dw=sub(add(mul(delta,1/h),mul(error,rate)),xyz(b.angvel()))
  b.applyTorqueImpulse(vec(cap(inertiaTimes(b,dw),maxTorque*h)),true)
  return Math.min(maxForce,demand)
}

export function closest(a,b) {
  let best=null
  for (let i=0;i<a.numColliders();i++) for (let k=0;k<b.numColliders();k++) {
    const hit=a.collider(i).contactCollider(b.collider(k),length(sub(pos(a),pos(b)))+1)
    if (hit&&(!best||hit.distance<best.distance)) best=hit
  }
  return best
}
