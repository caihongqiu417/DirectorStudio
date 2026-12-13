import {createHash} from 'node:crypto'
import {zero,vec,quat,xyz,add,sub,length,unit,inv,product,rotate,local,
  pos,rot,pose,blend,finite,positive,check} from './math.mjs'
import {mount,mountEffort,setTarget,dragStart,dragPath,dragMotor,inspect} from './mechanics.mjs'
import {createBody,proxyPose,follow,closest} from './bodies.mjs'
import {collect,supports} from './contacts.mjs'

const hash=data=>createHash('sha256').update(data).digest('hex')
const stateOf=b=>({...pose(b),velocity:xyz(b.linvel()),angularVelocity:xyz(b.angvel())})
const heldPose=(p,h)=>({position:add(p.position,rotate(p.rotation,h.offset)),rotation:product(p.rotation,h.rotation)})

export function build(R,config) {
  const gravity=finite(config.gravity??[0,-9.81,0]), hz=positive(config.hz??120)
  const iterations=config.iterations??8, pgs=config.pgs??1
  for(const count of [iterations,pgs])check(Number.isInteger(count)&&count>0&&count<=128,'Invalid iteration count')
  const contactHz=positive(config.contactHz??300), prediction=positive(config.prediction??.02)
  positive(config.graspForce??150)
  positive(config.graspTorque??12)
  const signature=hash(JSON.stringify(['rigid/2',R.version(),config]))
  let world=new R.World(vec(gravity)), queue=new R.EventQueue(true)
  world.numSolverIterations=iterations
  // Own the subdivision here. Additional internal CCD passes can overwrite the
  // just-resolved impact impulse before the public manifold is sampled.
  world.integrationParameters.maxCcdSubsteps=1
  world.integrationParameters.contact_natural_frequency=contactHz
  world.integrationParameters.normalizedAllowedLinearError=.0001
  world.integrationParameters.numInternalPgsIterations=pgs
  world.integrationParameters.normalizedPredictionDistance=prediction
  const specs=new Map(), handles=new Map(), colliders=new Map()
  const body=id=>{
    check(handles.has(id),'Unknown rigid body '+id)
    return world.getRigidBody(handles.get(id))
  }
  const proxies=config.proxies??[]
  let joints=[], holds=[], touched=[], previous=new Map(), tick=null, constraints=new Map()
  const joint=id=>{
    const j=joints.find(x=>x.id===id)
    check(j,'Unknown joint '+id)
    return j
  }
  const addBody=b=>{
    check(typeof b.id==='string'&&b.id&&!specs.has(b.id),'Invalid or duplicate rigid ID '+b.id)
    specs.set(b.id,b)
    handles.set(b.id,createBody(R,world,b,colliders))
  }
  try {
    for (const b of config.bodies??[]) addBody({...b,proxy:false,mode:b.mode??(b.mass===0?'fixed':'dynamic')})
    for (const p of proxies) {
      check(typeof p.actor==='string'&&typeof p.joint==='string','Expected actor and joint IDs on '+p.id)
      positive(p.maxForce??300)
      positive(p.maxTorque??20)
      positive(p.recoveryRate??9)
      addBody({...p,proxy:true,mode:'dynamic',mass:p.mass??1.5,
        shape:p.end?{type:'capsule',radius:p.radius,halfHeight:p.halfHeight??.1}:{type:'sphere',radius:p.radius}})
    }
    for (const j of config.joints??[]) {
      check(j.id&&typeof j.id==='string'&&!joints.some(x=>x.id===j.id),'Invalid or duplicate joint ID')
      const m=mount(R,world,body,j)
      joints.push(m)
      if(j.target!=null) setTarget(world,body,m,j.target)
    }
  } catch (err) {
    dispose()
    throw err
  }
  function skip(a,b) {
    const x=specs.get(a), y=specs.get(b)
    if(x.proxy&&y.proxy&&x.actor===y.actor) return true
    if(constraints.get(a)?.proxies.includes(b)||constraints.get(b)?.proxies.includes(a)) return true
    if(joints.some(j=>!j.collideConnected&&((a===j.parent&&b===j.child)||(b===j.parent&&a===j.child)))) return true
    return holds.some(h=>(a===h.proxy&&b===h.body)||(b===h.proxy&&a===h.body))
  }
  const hooks={
    filterContactPair(a,b){return skip(colliders.get(a),colliders.get(b))?null:R.SolverFlags.COMPUTE_IMPULSE},
    filterIntersectionPair(){return false}
  }
  function dispose() {
    world?.free()
    queue?.free()
    world=queue=null
  }
  function snapshot() {
    const bytes=Buffer.from(world.takeSnapshot())
    return {signature,checksum:hash(bytes),world:bytes.toString('base64'),
      ...structuredClone({tick,joints,holds,touched,previous:[...previous],constraints:[...constraints]})}
  }
  function restore(saved) {
    check(world && saved.signature===signature,'Incompatible snapshot')
    const bytes=Buffer.from(saved.world,'base64')
    check(hash(bytes)===saved.checksum,'Corrupt physics snapshot')
    const state=structuredClone(saved), replacement=R.World.restoreSnapshot(bytes)
    world.free()
    world=replacement
    tick=state.tick
    holds=state.holds
    joints=state.joints
    touched=state.touched
    previous=new Map(state.previous)
    constraints=new Map(state.constraints)
  }

  function step(frame) {
    check(world,'Disposed rigid system')
    const {actors=[],bodies=[],events:commands=[],dt}=frame
    const steps=Math.ceil(positive(dt)*hz-1e-9)
    check(steps>=1&&steps<=240,'Unsupported substep count')
    const h=dt/steps
    check(Number.isSafeInteger(frame.tick)&&(tick===null||frame.tick>tick),'Restore before rewinding rigid time')
    tick=frame.tick
    const events=[], contacts=new Map(), motion=new Map()
    const emit=(type,data)=>events.push({type,tick,...structuredClone(data)})
    const release=(hold,reason)=>{
      holds=holds.filter(x=>x!==hold)
      world.removeImpulseJoint(world.getImpulseJoint(hold.handle),true)
      if(hold.drag) setTarget(world,body,joint(hold.drag.joint),null)
      emit('rigid.released',{body:hold.body,proxy:hold.proxy,reason,...stateOf(body(hold.body))})
    }

    for(const p of proxies) {
      const rb=body(p.id), to=proxyPose(p,actors.find(a=>a.id===p.actor))
      if(!to) {
        const hold=holds.find(x=>x.proxy===p.id)
        if(hold) release(hold,'trackingLost')
        rb.setEnabled(false)
        previous.delete(p.id)
        continue
      }
      if(!previous.has(p.id)) {
        rb.setEnabled(true)
        rb.setTranslation(vec(to.position),true)
        rb.setRotation(quat(to.rotation),true)
        rb.setLinvel(vec(zero),true)
        rb.setAngvel(vec(zero),true)
        if(p.end&&!p.halfHeight) rb.collider(0).setHalfHeight(to.halfHeight)
      }
      motion.set(p.id,{from:previous.get(p.id)??to,to})
    }
    world.propagateModifiedBodyPositionsToColliders()
    for (const b of bodies) if (specs.get(b.id)?.mode==='kinematic') {
      const from=pose(body(b.id))
      const to={position:finite(b.position),rotation:unit(finite(b.rotation??from.rotation,4))}
      motion.set(b.id,{from,to})
    }
    const commanded=new Set()
    for(const e of commands) {
      if(e.type==='rigid.grab'||e.type==='rigid.release') commanded.add(e.body)
      switch(e.type) {
        case 'rigid.impulse': {
          const rb=body(e.body), impulse=vec(finite(e.impulse))
          if(e.point) rb.applyImpulseAtPoint(impulse,vec(finite(e.point)),true)
          else rb.applyImpulse(impulse,true)
          break
        }
        case 'rigid.drive': setTarget(world,body,joint(e.joint),e.target); break
        case 'rigid.release': {
          const hold=holds.find(x=>x.body===e.body&&(!e.proxy||x.proxy===e.proxy))
          if(hold) release(hold,'command')
          break
        }
        case 'rigid.grab': {
          const p=body(e.proxy), b=body(e.body)
          check(specs.get(e.proxy).proxy&&b.isDynamic()&&!specs.get(e.body).proxy,'Invalid grab pair')
          const active=motion.has(e.proxy)
          const hit=active?closest(p,b):null, distance=hit?.distance??null
          const busy=holds.some(x=>x.body===e.body||x.proxy===e.proxy)
          if(!hit||busy||distance>(e.reach??.025)) {
            emit('rigid.missed',{body:e.body,proxy:e.proxy,distance,reason:!active?'trackingLost':busy?'busy':'distance'})
            break
          }
          const j=joints.find(x=>x.child===e.body)
          const hold={body:e.body,proxy:e.proxy,offset:local(p,pos(b)),rotation:product(inv(rot(p)),rot(b)),
            force:positive(e.maxForce??150),torque:positive(e.maxTorque??12),breakDistance:positive(e.breakDistance??.12),
            drag:j?dragStart(body,j,motion.get(e.proxy).from.position,p):null}
          // The local frames meet on the two actual surfaces. Both masses and
          // the surroundings participate in the same solve, even on a jammed hinge.
          const binding=R.JointData.fixed(vec(local(p,xyz(hit.point1))),quat(inv(rot(p))),
            vec(local(b,xyz(hit.point2))),quat(inv(rot(b))))
          const link=world.createImpulseJoint(binding,p,b,true)
          link.setContactsEnabled(false)
          hold.handle=link.handle
          holds.push(hold)
          emit('rigid.grabbed',{body:e.body,proxy:e.proxy,distance})
          break
        }
      }
    }

    // An upstream grasp can provide an absolute pose instead of issuing grab commands.
    // On transfer start at the actual pose, not the previous holder's unreachable target.
    const inputs=config.graspCommandsOnly?[]:(frame.channels?.grasp?.constraints??[]), driven=new Map()
    for(const c of inputs) {
      const id=c.bodyId, target=c.bodyTarget
      if(c.role!=='primary'||!target||!handles.has(id)||!body(id).isDynamic()) continue
      if(commanded.has(id)||holds.some(h=>h.body===id)||joints.some(j=>j.child===id)) continue
      const last=constraints.get(id), owner=JSON.stringify([c.actorId,c.side])
      const hands=inputs.filter(x=>x.bodyId===id&&x.tracked!==false)
      const bound=proxies.filter(p=>hands.some(x=>p.actor===x.actorId&&
        (p.side===x.side||p.joint.toLowerCase()===x.side+'hand'))).map(p=>p.id)
      const from=last?.owner===owner?last.to:pose(body(id))
      const to={position:finite(target.position),rotation:unit(finite(target.rotation??from.rotation,4))}
      driven.set(id,{owner,proxies:bound,from,to:structuredClone(to)})
    }
    for(const [id] of constraints) if(!driven.has(id)&&!holds.some(h=>h.body===id)) {
      emit('rigid.released',{body:id,reason:'constraintEnded',...stateOf(body(id))})
    }
    constraints=driven
    const paths=new Map()
    for(const j of joints) {
      const hold=holds.find(x=>x.drag?.joint===j.id)
      if(!hold && (j.target===null || !body(j.parent).isKinematic()))continue
      const parentMotion=motion.get(j.parent)
      const feed=mountEffort(body,j,parentMotion,hold&&body(hold.proxy),dt)
      if(hold) paths.set(hold.proxy,{path:dragPath(body,j,motion.get(hold.proxy),parentMotion),feed})
      else setTarget(world,body,j,j.target,0,0,feed)
    }
    world.timestep=h
    for(let k=1;k<=steps;k++) {
      for(const [id,d] of driven) {
        const from=blend(d.from,d.to,(k-1)/steps), to=blend(d.from,d.to,k/steps)
        d.effort=follow(body(id),from,to,h,gravity,config.graspForce??150,config.graspTorque??12)
      }
      for(const [id,path] of motion) {
        const b=body(id), p=specs.get(id)
        const from=blend(path.from,path.to,(k-1)/steps), to=blend(path.from,path.to,k/steps)
        if (!p.proxy) {
          b.setNextKinematicTranslation(vec(to.position))
          b.setNextKinematicRotation(quat(to.rotation))
          continue
        }
        const hold=holds.find(x=>x.proxy===id)
        if (hold) {
          const prop=body(hold.body)
          hold.error=length(sub(from.position,pos(b)))
          if(!hold.drag && hold.error>hold.breakDistance) release(hold,'slipped')
          else {
            if(hold.drag) {
              const j=joint(hold.drag.joint)
              const {path,feed}=paths.get(id)
              dragMotor(world,body,j,hold.drag,path,k/steps,to.position,h,feed)
            } else {
              hold.effort=follow(prop,heldPose(from,hold),heldPose(to,hold),h,gravity,hold.force,hold.torque)
            }
            continue
          }
        }
        follow(b,from,to,h,zero,p.maxForce??300,p.maxTorque??20,p.recoveryRate??9)
      }
      world.step(queue,hooks)
      for(const id of driven.keys()) body(id).resetForces(false)
      for(const hold of holds) if(!hold.drag) body(hold.body).resetForces(false)
      collect(world,colliders,body,skip,contacts,k,steps)
    }
    previous=new Map([...motion].map(([id,p])=>[id,structuredClone(p.to)]))
    for(const hold of holds) {
      const hand=body(hold.proxy)
      hold.error=length(sub(previous.get(hold.proxy).position,pos(hand)))
      hold.surfaceGap=closest(hand,body(hold.body))?.distance??null
    }
    const list=[...contacts.values()]
    const active=[]
    for(const [key,c] of contacts) {
      if(!touched.includes(key)) emit('rigid.contact',c)
      if(c.atEnd) active.push(key)
      else if(!touched.includes(key)) emit('rigid.separate',{a:c.a,b:c.b})
    }
    for(const key of touched) if(!active.includes(key)) {
      const [a,b]=JSON.parse(key)
      emit('rigid.separate',{a,b})
    }
    touched=active
    const poses=[], proxyStates=[]
    for (const [id,p] of specs) {
      const b=body(id)
      if(!b.isEnabled()) continue
      const state={id,...stateOf(b)}
      if(p.proxy) {
        const desired=previous.get(id).position
        proxyStates.push({...state,actor:p.actor,joint:p.joint,desired:[...desired],error:length(sub(desired,state.position))})
      } else poses.push(state)
    }
    const mechanical=joints.map(j=>inspect(body,j,list,emit))
    const grasp=[...driven].map(([id,d])=>({body:id,effort:d.effort,error:length(sub(d.to.position,pos(body(id))))}))
    return {bodies:poses,events,channels:{rigid:{steps,contacts:list,supports:supports(list,gravity,dt),
      joints:structuredClone(mechanical),proxies:proxyStates,holds:structuredClone(holds.map(({handle,...h})=>h)),grasp}}}
  }
  return {step,snapshot,restore,dispose}
}
