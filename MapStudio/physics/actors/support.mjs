import {add,sub,unit,cross,rotate,axisAngle,len,ease} from './math.mjs'
import {sides,hip,local,world,proxies} from './contacts.mjs'
import {segmentGap} from './clearance.mjs'

const trunk=new Set(['back','head','torso','LeftShoulder','RightShoulder'])

// Find the smallest swing with a clear front surface. Never turn through
// the support to get to its far side. Leave infeasibility to diagnostics.
function swing(j,base,axis,parts,keys,body,limit,margin=0) {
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
  if(source>=margin-1e-7)return
  // A free arm may steer before the box. Ease into that correction without
  // putting a safety offset between an intentional back support and the pad.
  const steer=margin ? .14*ease((margin-source)/(margin*1.5)) : 0
  let lo=0,hi=steer
  if(gap(hi)<0){
    lo=hi
    hi=limit
    if(gap(hi)<0)return
    for(let k=0;k<13;k++){
      const mid=(lo+hi)/2
      if(gap(mid)<0)lo=mid
      else hi=mid
    }
  }
  for(const k of keys)j[k]=turn(j[k],hi)
}

export function clearBack(j,body,rig) {
  const normal=sub(world(body,[0,0,1]),body.position)
  const parts=()=>proxies('',j,null,1,rig)
  // The pelvis is parent to both legs. Rotating it around their midpoint
  // would change the offsets of both hip sockets when the actor turns.
  const pivot=j.Pelvis??hip(j)
  if(!pivot)return
  const keys=Object.keys(j).filter(k=>!/(Thigh|Shin|Foot|Toes)$/.test(k))
  swing(j,pivot,cross([0,1,0],normal),parts().filter(p=>trunk.has(p.key)),keys,body,.58)
  const arms=parts()
  for(const s of sides){
    const a=j[s+'UpperArm'],b=j[s+'Forearm']
    if(!a||!b)continue
    const names=[s+'UpperArm',s+'Forearm',s+'Hand']
    const movable=names.filter(k=>j[k])
    swing(j,a,cross(sub(b,a),normal),arms.filter(p=>names.includes(p.key)),movable,body,.75,.045)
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
