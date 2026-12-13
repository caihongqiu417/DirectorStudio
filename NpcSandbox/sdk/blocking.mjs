// +Y up, X/Z ground in metres. All step and turn timing is in seconds.
// The host can replace this small preview policy with its own stage or navigation.
import {smallGroup,groupMarks,groupStride,groupLooks} from './group.mjs'
import {battleAt} from './battle.mjs'
const clamp=x=>Math.min(1,Math.max(0,x))
const smooth=x=>(x=clamp(x),x*x*(3-2*x))
export const contacts=[.56,1.04]
export const strideHeight=distance=>Math.min(1,.25+Math.abs(distance)/.82)
export function blockingAt(take,frame,spread=1,strideLimit=.60){
  if(take.genre==='fantasy')return battleAt(take,frame,spread)
  const ids=take.cast.map(c=>c.id)
  const group=smallGroup(take)
  const poses=group?groupMarks(take,spread):ids.map((_,i)=>{
    const sign=i%2?1:-1,rank=i>>1
    return {x:sign*(1.04+rank*1.06)*spread,z:-rank*.88,yaw:-sign*1.23,partner:i^1,step:null}
  })
  for(const cue of take.cues){
    const t=(frame-cue.frame)/take.fps
    if(t<0)break
    const a=ids.indexOf(cue.actor),b=ids.indexOf(cue.target)
    const actor=poses[a],other=poses[b],dx=other.x-actor.x,dz=other.z-actor.z
    const distance=Math.hypot(dx,dz)
    if(distance<.01)continue
    const heading=Math.atan2(dx,dz)
    function turn(p,yaw,partner){
      const diff=yaw-p.yaw
      p.yaw+=Math.atan2(Math.sin(diff),Math.cos(diff))*smooth(t/.57)
      p.partner=partner
    }
    const side=Math.sign(dx)||1
    if(!group){
      turn(actor,heading-side*.31,b)
      turn(other,heading+Math.PI+side*.31,a)
    }
    let stride=cue.action==='approach'?Math.min(strideLimit,distance-1.31):cue.action==='retreat'?-.49:0
    if(!stride||cue.action==='approach'&&stride<.18||cue.frames<take.fps*1.08)continue
    const step=group?groupStride(poses,actor,dx/distance,dz/distance,stride):null
    if(group&&!step)continue
    if(step)stride=step.stride
    const x=dx*stride/distance,z=dz*stride/distance
    if(Math.abs(actor.x+x)>3.15||Math.abs(actor.z+z)>1.62||
        poses.some(p=>p!==actor&&Math.hypot(p.x-actor.x-x,p.z-actor.z-z)<.91))continue
    // Both support feet are fixed in world space until their own swing phase.
    // Offset the centre of mass over the supporting leg before the first lift.
    const progress=smooth((t-.055)/1.05)
    const rotation=step?.rotation??0
    actor.yaw+=rotation*progress
    actor.x+=x*progress;actor.z+=z*progress
    if(t<1.2){
      const swing=contacts.map((land,j)=>{
        const u=clamp((t-land+.43)/.43)
        const advance=smooth(u)-progress
        const lift=.067*(group?strideHeight(stride):1)
        return {x:x*advance,y:lift*Math.sin(Math.PI*u)**1.6,z:z*advance,phase:u,...(group?{yaw:rotation*advance}:{})}
      })
      actor.step={swing,phase:t/1.2,forward:Math.sign(stride)}
    }
  }
  if(group)groupLooks(take,frame,poses)
  return poses
}
