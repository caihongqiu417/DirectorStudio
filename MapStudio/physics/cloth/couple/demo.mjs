import { sample } from '../takes.mjs'
import { add, mix } from '../contact.mjs'

// 复用双人手轨。球的世界姿态完全由求解器给出，输入帧只含演员。
export function demo() {
  const frames=Array.from({length:162},(_,tick)=>({
    ...sample({type:'line',reach:0.812},tick,30), bodies:[]
  }))
  const body={id:'weight',position:[0,0.43,0.203],radius:0.125,mass:0.21}
  const items=[], attachments=[], count=10
  for (const [i,actor] of frames[0].actors.entries()) {
    const joint=i===0?'LeftHand':'RightHand', id='cord-'+actor.id
    const offset=[i===0?-0.1:0.1,0.075,0]
    const start=actor.joints[joint], end=add(body.position,offset)
    const vertices=Array.from({length:count+1},(_,j)=>mix(start,end,j/count))
    items.push({id,kind:'rope',vertices,pins:[{actor:actor.id,joint,index:0}],
      radius:0.015,density:0.14,damping:3,compliance:1e-5,bendCompliance:null})
    attachments.push({item:id,index:count,body:body.id,offset,compliance:1e-6})
  }
  const config={items,colliders:[],groundY:0,hz:480,iterations:16,
    coupling:{enabled:true,bodies:[body],attachments}}
  return {config,frames}
}
