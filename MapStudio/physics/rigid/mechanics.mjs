import {add,sub,mul,dot,cross,length,unit,vec,quat,xyz,rot,local,worldPoint,mix,
  rotate,between,product,inv,twist,rotationVector,check,finite,positive,clamp} from './math.mjs'
import {inertiaTimes} from './bodies.mjs'

// For a hinge use the parallel-axis theorem. The inertia tensor reported by
// Rapier is about the centre of mass, not about the hinge line.
function load(b,hinge,axis,pivot) {
  if(!hinge) return b.mass()
  const lever=cross(sub(xyz(b.worldCom()),pivot),axis)
  return dot(axis,inertiaTimes(b,axis))+b.mass()*dot(lever,lever)
}

// Construct matching local frames, even when the parent and child have different rest rotations.
export function mount(R,world,body,j) {
  const a=body(j.parent), b=body(j.child)
  const hinge=j.type==='hinge'||j.type==='revolute'
  check(hinge||j.type==='slider'||j.type==='prismatic','Unknown joint type '+j.type)
  check(b.isDynamic()&&a!==b,'A joint needs a dynamic child distinct from its parent')
  const axis=unit(finite(j.axis)), x=between([1,0,0],axis)
  const pivot=finite(j.pivot??xyz(b.translation()))
  const pa=local(a,pivot), pb=local(b,pivot)
  const qa=product(inv(rot(a)),x), qb=product(inv(rot(b)),x)
  const build=hinge?R.JointData.revolute:R.JointData.prismatic
  const joint=world.createImpulseJoint(build(vec(pa),vec(pb),vec(axis)),a,b,true)
  joint.setLocalFrame1(vec(pa),quat(qa))
  joint.setLocalFrame2(vec(pb),quat(qb))
  joint.setContactsEnabled(j.collideConnected??false)
  const [lo,hi]=finite(j.limits,2)
  check(lo<=0&&hi>=0&&lo<hi&&(!hinge||(lo>-Math.PI&&hi<Math.PI)),'Invalid limits '+j.id)
  joint.setLimits(lo,hi)
  joint.configureMotorModel(R.MotorModel.ForceBased)
  const childLoad=load(b,hinge,axis,pivot)
  const inverseParentLoad=a.isDynamic()?1/load(a,hinge,axis,pivot):0
  return {...j,pa,pb,qa,qb,hinge,childLoad,inverseParentLoad,
    handle:joint.handle,target:null,blocked:[],limit:null}
}

function measure(body,j) {
  const a=body(j.parent), b=body(j.child)
  const pivot=worldPoint(a,j.pa), tip=worldPoint(b,j.pb)
  const qa=product(rot(a),j.qa), qb=product(rot(b),j.qb)
  const axis=rotate(qa,[1,0,0]), delta=sub(tip,pivot)
  const value=j.hinge?twist(product(inv(qa),qb),[1,0,0]):dot(axis,delta)
  const drift=length(j.hinge?delta:sub(delta,mul(axis,value)))
  const velocity=j.hinge?sub(xyz(b.angvel()),xyz(a.angvel())):
    sub(xyz(b.velocityAtPoint(vec(tip))),xyz(a.velocityAtPoint(vec(tip))))
  return {pivot,axis,value,drift,speed:dot(axis,velocity)}
}

// A mounted drive must also accelerate its payload with the set. Estimate
// the prescribed base acceleration in SI units from the authored next pose
// and the previous actual velocity. Never cancel gravity, impacts or user
// impulses here. A passive joint gets no feed-forward effort.
export function mountEffort(body,j,parentMotion,hand,dt) {
  const parent=body(j.parent)
  if(!parent.isKinematic())return 0
  const {axis,pivot}=measure(body,j)
  const center=xyz(parent.worldCom())
  const next=parentMotion?.to??{position:xyz(parent.translation()),rotation:rot(parent)}
  const finalCenter=add(next.position,rotate(next.rotation,xyz(parent.localCom())))
  const v=mul(sub(finalCenter,center),1/dt)
  const w=mul(rotationVector(product(next.rotation,inv(rot(parent)))),1/dt)
  const a=mul(sub(v,xyz(parent.linvel())),1/dt)
  const alpha=mul(sub(w,xyz(parent.angvel())),1/dt)
  function effort(b) {
    const com=xyz(b.worldCom()), arm=sub(com,center)
    const linear=add(a,add(cross(alpha,arm),cross(w,cross(w,arm))))
    const force=mul(linear,b.mass())
    if(!j.hinge)return dot(axis,force)
    const spin=add(inertiaTimes(b,alpha),cross(w,inertiaTimes(b,w)))
    return dot(axis,add(cross(sub(com,pivot),force),spin))
  }
  return effort(body(j.child))+(hand?effort(hand):0)
}

export function setTarget(world,body,j,value,rate=0,attachedLoad=0,feed=0) {
  check(value===null||Number.isFinite(value),'Expected a motor target or null')
  j.target=value
  const joint=world.getImpulseJoint(j.handle)
  if (value===null) {
    joint.configureMotorVelocity(0,0)
    joint.setMotorMaxForce(0)
  } else {
    // Keep the director's request for diagnostics, but never drive through a joint stop.
    const gain=positive(j.stiffness??320)
    // Convert stiffness (s^-2) and damping (s^-1) to physical coefficients.
    // The configured force / torque cap remains absolute across recasting.
    const mass=1/(1/(j.childLoad+attachedLoad)+j.inverseParentLoad)
    const damping=positive(j.damping??2*Math.sqrt(gain))*mass
    // damping * (rate - velocity) + feed, inside the same force/torque cap.
    joint.configureMotor(clamp(value,...j.limits),rate+feed/damping,gain*mass,damping)
    joint.setMotorMaxForce(positive(j.maxForce??(j.hinge?35:90)))
  }
  body(j.child).wakeUp()
}

// Drive a handle by the change in angle/travel since grasp. The solver owns the resulting pose.
export function dragStart(body,j,hand,proxy) {
  const {axis,pivot,value}=measure(body,j)
  return {joint:j.id,from:local(body(j.parent),hand),requested:value,load:load(proxy,j.hinge,axis,pivot)}
}
function travel(j,start,end) {
  const axis=rotate(j.qa,[1,0,0])
  const from=sub(start,j.pa), to=sub(end,j.pa)
  if (!j.hinge) return dot(sub(to,from),axis)
  const radial=v=>sub(v,mul(axis,dot(axis,v)))
  const x=radial(from), y=radial(to)
  return Math.atan2(dot(axis,cross(x,y)),dot(x,y))
}

// Convert both authored endpoints to the mounting frame BEFORE interpolation.
// World-space chords on a moving, rotating set must not drive the mechanism.
export function dragPath(body,j,handMotion,parentMotion) {
  const parent=body(j.parent)
  if(!parent.isKinematic()) return null
  const start=local(parent,handMotion.from.position)
  const to=parentMotion?.to
  const end=to?rotate(inv(to.rotation),sub(handMotion.to.position,to.position)):
    local(parent,handMotion.to.position)
  return {start,end}
}

// Integrate relative travel instead of wrapping a hinge at ±π. Damping acts
// against reachable target speed, including the instant travel hits a stop.
export function dragMotor(world,body,j,drag,path,t,hand,h,feed) {
  const point=path?mix(path.start,path.end,t):local(body(j.parent),hand)
  const start=drag.requested
  const end=start+travel(j,drag.from,point)
  drag.from=point
  drag.requested=end
  const rate=(clamp(end,...j.limits)-clamp(start,...j.limits))/h
  setTarget(world,body,j,end,rate,drag.load,feed)
}

export function inspect(body,j,contacts,emit) {
  const m=measure(body,j), {axis,pivot,value}=m
  const [lo,hi]=j.limits, tolerance=j.tolerance??(j.hinge ? .005 : .002)
  const limit=value<=lo+tolerance?'min':value>=hi-tolerance?'max':null
  const direction=Math.sign((j.target??value)-value), blockers=new Set()
  // A support below a drawer exerts normal impulses, but does not oppose horizontal travel.
  if (j.target!==null && Math.abs(clamp(j.target,lo,hi)-value)>tolerance) {
    for (const c of contacts) {
      if (!c.atEnd||c.impulse<=1e-7||![c.a,c.b].includes(j.child)) continue
      const other=c.a===j.child?c.b:c.a
      if (other===j.parent) continue
      const outward=mul(c.normal,c.a===j.child?1:-1)
      const travel=j.hinge?cross(axis,sub(c.point,pivot)):axis
      if (direction*dot(travel,outward)>0.05*length(travel)) blockers.add(other)
    }
  }
  const blocked=[...blockers].sort()
  if (limit!==j.limit && limit) emit('joint.limit',{joint:j.id,limit,value})
  if (blocked.join('\0')!==j.blocked.join('\0')) emit(blocked.length?'joint.blocked':'joint.clear',{joint:j.id,blocked,value})
  j.limit=limit
  j.blocked=blocked
  return {id:j.id,type:j.type,child:j.child,unit:j.hinge?'rad':'m',...m,target:j.target,limit,blocked}
}
