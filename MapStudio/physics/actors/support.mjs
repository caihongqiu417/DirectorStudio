import {add,sub,unit,cross,rotate,axisAngle,len,ease} from './math.mjs'
import {sides,hip,local,world,proxies} from './contacts.mjs'
import {segmentGap} from './clearance.mjs'

const trunk=new Set(['back','head','torso','LeftShoulder','RightShoulder'])

// Find the smallest swing with a clear front surface. Never turn through
// the support to get to its far side. Leave infeasibility to diagnostics.
function swing(j,base,axis,parts,keys,body,limit,soft,margin=0,steer=0,residual=0) {
  if(!parts.length||!base||len(axis)<1e-8)return
  const n=unit(axis)
  const turn=(p,angle)=>add(base,rotate(axisAngle(n,angle),sub(p,base)))
  function gap(angle){
    let g=Infinity
    for(const p of parts){
      const a=local(body,turn(p.a,angle)),b=local(body,turn(p.b,angle))
      g=Math.min(g,segmentGap(a,b,p.radius,body.halfExtents))
    }
    return g
  }
  const source=gap(0)
  if(source>=margin+soft-1e-7&&residual<1e-5)return
  // Round the transition into a unilateral constraint. The derivative of
  // this quadratic joins both the free motion and the constrained pose.
  // Near a shoulder pivot an angle change barely increases clearance.
  // Limit anticipatory steering in angle space for a free arm.
  const target=steer?0:margin+(soft ? Math.max(0,source-margin+soft)**2/(4*soft) : 0)
  let hi=steer?steer*ease((soft-source)/(soft*1.65)):0
  if(gap(hi)<target){
    let lo=hi
    hi=limit
    if(gap(hi)<target)return
    for(let k=0;k<14;k++){
      const mid=(lo+hi)/2
      if(gap(mid)<target)lo=mid
      else hi=mid
    }
  }
  if(residual>hi&&gap(residual)>=0)hi=residual
  for(const k of keys)j[k]=turn(j[k],hi)
  return hi
}

export function clearBack(j,body,rig,weight,previous,response,dt) {
  const normal=sub(world(body,[0,0,1]),body.position)
  const parts=()=>proxies('',j,null,1,rig)
  // The pelvis is parent to both legs. Rotating it around their midpoint
  // would change the offsets of both hip sockets when the actor turns.
  const pivot=j.Pelvis??hip(j)
  if(!pivot)return
  const keys=Object.keys(j).filter(k=>!/(Thigh|Shin|Foot|Toes)$/.test(k))
  const free=1-ease(weight)
  swing(j,pivot,cross([0,1,0],normal),parts().filter(p=>trunk.has(p.key)),keys,body,.58,.028*free,.0012*free)
  const arms=parts()
  for(const s of sides){
    const a=j[s+'UpperArm'],b=j[s+'Forearm']
    if(!a||!b)continue
    const names=[s+'UpperArm',s+'Forearm',s+'Hand']
    const movable=names.filter(k=>j[k])
    const id=JSON.stringify([body.id,s])
    const residual=(previous.swings?.[id]??0)*Math.exp(-10*dt)
    const angle=swing(j,a,cross(sub(b,a),normal),arms.filter(p=>names.includes(p.key)),movable,body,.75,.05,0,.14,residual)
    if(angle)(response.swings??={})[id]=angle
  }
}

export function backContact(j,body,rig) {
  let gap=Infinity,key
  for(const p of proxies('',j,null,1,rig)){
    if(!trunk.has(p.key))continue
    const d=segmentGap(local(body,p.a),local(body,p.b),p.radius,body.halfExtents)
    if(d<gap){gap=d;key=p.key}
  }
  return {gap,key}
}
