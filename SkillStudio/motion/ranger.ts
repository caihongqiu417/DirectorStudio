import * as THREE from 'three'
import type {Joint,Pose} from './index'

const {clamp,euclideanModulo,smoothstep}=THREE.MathUtils
const ease=(u:number)=>smoothstep(u,0,1)
const opposite=(name:string)=>name.replace(/_([lr])$/,(_,s)=>s==='r'?'_l':'_r')

/** Quaternius 骨架用骨盆、三段脊柱、锁骨和独立手指。原片是左手施法。 */
export function rangerMotion(model:THREE.Group,joints:Map<string,Joint>) {
  const bone=(name:string)=>model.getObjectByName(name)!
  const rest=new Map(Array.from(joints,([name,{bone}])=>[name,bone.quaternion.clone()]))
  const q=new THREE.Quaternion(), v=new THREE.Vector3()
  const upper=/^(clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)_/
  const lower=/^(pelvis|thigh_|calf_|foot_|ball_)/
  const anchor=new THREE.Vector3(), ray=new THREE.Vector3(), goal=new THREE.Vector3()
  const parentQ=new THREE.Quaternion()
  const spine=bone('spine_01')
  const spineRest=spine.quaternion.clone()
  function reach(side:string,x:number,y:number,z:number,weight:number) {
    const shoulder=bone('upperarm_'+side)
    shoulder.getWorldPosition(anchor)
    bone('middle_01_'+side).getWorldPosition(ray).sub(anchor).normalize()
    model.localToWorld(goal.set(x,y,z)).sub(anchor).normalize()
    shoulder.parent!.getWorldQuaternion(parentQ).invert()
    ray.applyQuaternion(parentQ)
    goal.applyQuaternion(parentQ)
    q.setFromUnitVectors(ray,goal)
    q.slerp(parentQ.identity(),1-weight)
    shoulder.quaternion.premultiply(q)
  }
  return function evaluate(p:Pose) {
    model.position.y=0
    const end=Math.max(.002,p.duration)
    const r=clamp(p.release,.001,end-.001)
    const t=clamp(p.time,0,end),u=t/r,vAfter=(t-r)/(end-r)
    const strength=clamp(p.power,.5,1.5)
    let clip='Idle_Loop',at=0,mix=0,lift=0,grounded=true
    let idleTime=euclideanModulo(p.time,2.5)
    const both=p.hand==='center'
    const cast=p.action==='cast'||p.action==='gather'
    const sweep=p.action==='sweep', leap=p.action==='leap'
    const travel=p.action==='move'
    const aiming=ease(u/.94)*(1-ease((vAfter-.1)/.9))
    let air=0
    if(cast) {
      clip='Spell_Simple_Shoot'
      // 原动作从已抬手开始，用完整的肩、肘和指骨姿态混合出起势与松手。
      mix=aiming
      at=t<=r?.165*u:.165+.335*vAfter
    }else if(sweep) {
      clip='Sword_Sweep'
      at=t<=r?(8+4*u)/30:(12+4*vAfter)/30
      mix=ease(u/.78)*(1-ease((vAfter-.16)/.84))
    }else if(leap) {
      clip='Leap'
      const f=t<=r?10*clamp((u-.42)/.58,0,1):vAfter<.5?10+20*vAfter:20+66*(vAfter-.5)
      at=f/30
      mix=ease(u/.42)*(1-ease((vAfter-.84)/.16))
      air=clamp(f/20,0,1)
      grounded=f<=0||f>=20
      const flight=.58*r+.5*(end-r)
      lift=4*air*(1-air)*clamp(9.81*flight*flight/8,.16,.7)*strength
    }else if(travel) {
      const run=Math.abs(p.speed??1)>1.85
      clip=run?'Jog_Fwd_Loop':'Walk_Loop'
      const dist=p.distance??Math.abs(p.speed??1.04)*p.time
      at=euclideanModulo(dist/(run?4.75:1.375),1)*(run?28:40)/30
      mix=p.travelMix??1
    }else if(p.action==='hit'||p.action==='frozen') {
      clip='Hit_Chest'
      const frozen=p.action==='frozen'
      at=frozen?Math.min(.09,t):t/end/3
      if(frozen)idleTime=at
      mix=ease(t/.055)*(1-ease((t/end-.76)/.24))*Math.min(1,.52+.48*strength)
    }
    for(const [name,joint] of joints){
      const node=joint.bone
      const ref=joint.tracks.get('Idle_Loop')
      if (ref?.quaternion) node.quaternion.fromArray(ref.quaternion.evaluate(idleTime))
      else node.quaternion.copy(rest.get(name)!)
      if (ref?.position) node.position.fromArray(ref.position.evaluate(idleTime))
      if (!mix || ((cast||sweep)&&lower.test(name))) continue
      const arm=upper.test(name)
      const active=both||name.endsWith('_'+p.hand[0])
      const useSpell=leap && arm && active
      const mirror=useSpell || cast ? (both ? arm&&name.endsWith('_r') : p.hand==='right')
        : sweep&&p.hand==='left'
      const from=(mirror?joints.get(opposite(name)):joint)?.tracks.get(useSpell?'Spell_Simple_Shoot':clip)
      if (!from) continue
      if(from.quaternion) {
        q.fromArray(from.quaternion.evaluate(useSpell?.16:at))
        if(mirror)q.set(q.x,-q.y,-q.z,q.w)
        node.quaternion.slerp(q,mix)
      }
      if(from.position)node.position.lerp(v.fromArray(from.position.evaluate(at)),mix)
    }
    // 左右换手时，骨盆维持原有站姿，腰椎接力转向施法肩。
    spine.quaternion.copy(spineRest)
    if(cast) {
      const pelvis=joints.get('pelvis')!
      q.fromArray(pelvis.tracks.get(clip)!.quaternion!.evaluate(at))
      if(p.hand==='right')q.set(q.x,-q.y,-q.z,q.w)
      if(both)q.set(q.x,0,0,q.w).normalize()
      q.premultiply(parentQ.copy(pelvis.bone.quaternion).invert()).multiply(spineRest)
      spine.quaternion.slerp(q,mix)
    }
    if(cast||leap||sweep) {
      const sides=both?['l','r']:[p.hand[0]]
      const height=p.action==='gather'?1.74:sweep?1.18:1.39
      for(const s of sides){
        const x=(s==='l'?1:-1)*(sweep&&!both?.72*(1-u):both?.145:.23)
        reach(s,x,height,.7,aiming*(sweep?.84:1))
      }
    }
    return {lift,grounded,mix}
  }
}
