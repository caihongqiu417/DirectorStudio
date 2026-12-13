import {buildSequence} from '../../sdk/kit'
import type {Runtime} from '../../sdk/runtime'
import {containsPoint} from '../brush/contours'
import type {InkWork} from './ink-author'

// Replace only the contact query of a drawn field. Graph scheduling and actor
// kinematics still use the SDK. Membership is evaluated at the release snapshot.
export function compileInk(work:InkWork,runtime:Runtime){
  const {project:p,contours}=work
  const layers=new Map(contours.layers.map(l=>[l.id,l]))
  const engine:Runtime={sample(skill,actors,t,origin,aim,origins){
    const frame=runtime.sample(skill,actors,t,origin,aim,origins)
    const l=layers.get(skill.id)
    if(l?.kind!=='field')return frame
    frame.contacts=[]
    if(t<skill.release)return frame
    for(const a of actors.slice(1)){
      if(a.team===actors[0].team||!containsPoint(l.outline,[a.pos.x,a.pos.z]))continue
      frame.contacts.push({time:skill.release,shot:0,target:a.id,pos:{...a.pos},immune:a.immune,secondary:frame.contacts.length>0})
    }
    if(!frame.contacts.length)frame.contacts.push({time:skill.release,shot:0,target:-1,immune:false,pos:aim})
    return frame
  }}
  return contours.layers.filter(l=>l.kind!=='stroke').map(l=>buildSequence(engine,p.skills,l.id,p.actors,(_,__,actors)=>({
    origins:[{...actors[0].pos,y:1.02}],aim:p.aim}),p.graph?.edges,p.graph?.behaviors))
}
