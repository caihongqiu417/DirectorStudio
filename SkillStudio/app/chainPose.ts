import * as T from 'three'
import type {Actor,Pose} from '../motion/index.js'
import {chain,rot,setRotation,world} from '../contrib/performance/chain.js'

type Posture={bone:T.Object3D,q:T.Quaternion,p:T.Vector3}
const buffers=new WeakMap<Actor,Posture[]>()

// Local joint rotations alone would swing a planted foot away from its anchor.
// Carry both end-effector positions through the same blend, including lifted feet.
function ankleTargets(actor:Actor){
  return ['l','r'].flatMap(side=>{
    const end=actor.root.getObjectByName('foot_'+side)
    const mid=end?.parent,top=mid?.parent
    if(!end||!mid||!top)return []
    return [{leg:chain(top,mid,end),p:world(end),q:rot(end)}]
  })
}

/** 每次从两段动作的绝对时刻重采，不使用上一显示帧。只混合局部关节，不移动世界脚点。 */
export function overlapPose(actor:Actor,from:Pose,to:Pose,u:number){
  if(u>=1)return actor.sample(to)
  actor.sample(from)
  if(u<=0)return
  let list=buffers.get(actor)
  if(!list){
    list=[]
    actor.root.traverse(bone=>{
      if(bone instanceof T.Bone||bone.parent===actor.root)
        list!.push({bone,q:new T.Quaternion(),p:new T.Vector3()})
    })
    buffers.set(actor,list)
  }
  const ankles=from.melee&&to.melee&&!from.motion&&!to.motion?ankleTargets(actor):[]
  for(const {bone,q,p} of list){q.copy(bone.quaternion);p.copy(bone.position)}
  actor.sample(to)
  const old=1-T.MathUtils.smoothstep(u,0,1)
  for(const {leg,p,q} of ankles){
    p.lerp(world(leg.end),1-old)
    q.slerp(rot(leg.end),1-old)
  }
  for(const {bone,q,p} of list){
    bone.quaternion.slerp(q,old)
    bone.position.lerp(p,old)
  }
  for(const {leg,p,q} of ankles){
    leg.solve(p,leg.bend())
    setRotation(leg.end,q)
  }
  actor.root.updateMatrixWorld(true)
  if(from.melee&&to.melee&&!from.motion&&!to.motion)actor.reground?.()
}
