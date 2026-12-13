// Input contains sampled hand poses, no full-body rig. Return a separate
// candidate take with the requested actor or the whole performance transformed.
import {Quaternion,Vector3} from 'three'

export function transformTake(input,{actorId=null,offset=[0,0,0],yaw=0}={}){
  if(offset.length!==3||!offset.every(Number.isFinite)||!Number.isFinite(yaw))
    throw new Error('Expected a finite translation and Y rotation')
  const take=structuredClone(input)
  const turn=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw)
  const shift=new Vector3(...offset)
  const point=p=>new Vector3(...p).applyQuaternion(turn).add(shift).toArray()
  const orientation=q=>turn.clone().multiply(new Quaternion(...q)).toArray()
  const moveMap=(obj,fn)=>Object.fromEntries(Object.entries(obj).map(([id,p])=>[id,fn(p)]))
  for(const frame of take.frames){
    if(actorId!==null&&!frame.actors.some(a=>a.id===actorId))throw new Error('Missing actor '+actorId)
    for(const actor of frame.actors){
      if(actorId!==null&&actor.id!==actorId)continue
      actor.joints=moveMap(actor.joints??{},point)
      for(const h of Object.values(actor.hands)){
        h.palm=point(h.palm)
        h.rotation=orientation(h.rotation)
        h.pads=moveMap(h.pads,point)
        h.fingers=moveMap(h.fingers,chain=>chain.map(point))
      }
    }
    // Live body samples override scene placement. Local box offsets and mesh
    // coordinates stay local. Scene anchors are resolved anew on every read.
    if(actorId===null)for(const b of frame.bodies){
      b.position=point(b.position)
      b.rotation=orientation(b.rotation)
    }
  }
  return take
}
