import {pivot} from '../push/turn.mjs'
import {rotatedLegs} from '../legs.mjs'
import {dist} from '../../../actors/math.mjs'

// Relieve the calf during the transition to shoe support. Compute the
// direction from the current rotated body and the observed contact side.
export function handover(take,raw,{degrees=1.5,lead=0,rise=2,fall=6}={}){
  const {id}=raw
  const side=take.metadata.recouple?.plan.side
  if(!side||!(Math.abs(degrees)<=8&&rise>0&&fall>0))throw Error('缺少转膝侧向或调节量无效')
  const foot=take.systems.rigid.proxies.find(p=>p.actor===id&&p.joint===side+'Foot')
  const t=raw.frames.findIndex(f=>f.contacts.some(c=>c.impulse>0&&[c.a,c.b].includes(foot.id)))
  if(t<0)throw Error('实测没有脚掌接力，不调整小腿')
  const project=structuredClone(take)
  const center=raw.frames[t].box.position
  const j=raw.frames[t].joints
  const sign=dist(pivot(j,side,1),center)>dist(pivot(j,side,-1),center)?1:-1
  const peak=t+lead
  const corrections=[]
  for(const [i,f] of project.frames.entries()){
    const x=(i-peak)/(i<peak?rise:fall)
    if(Math.abs(x)>=1)continue
    const actor=f.actors.find(a=>a.id===id)
    const amount=sign*degrees*(.5+.5*Math.cos(Math.PI*x))
    const next={...actor.joints,[side+'Shin']:pivot(actor.joints,side,amount)}
    const q=rotatedLegs(actor,next)
    for(const part of ['Thigh','Shin'])actor.rotations[side+part]=q[side+part]
    corrections.push({tick:i,degrees:amount,mm:1000*dist(next[side+'Shin'],actor.joints[side+'Shin'])})
    actor.joints=next
  }
  project.metadata.sustain.handover={t,side,sign,degrees,lead,rise,fall,corrections,reference:raw.source}
  return project
}
