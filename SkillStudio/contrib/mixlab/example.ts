import {createSkill,emptyProject,modify,pt,Session,type Project} from '../../sdk/document.js'
import {buildSequence} from '../../sdk/kit.js'
import type {Runtime} from '../../sdk/runtime.js'

/** 空工程实际候选、取消、采用与换位。 */
export function editExample(){
  const session=new Session(emptyProject())
  const first={...createSkill('引潮','rise'),pattern:'sweep' as const,release:.625,
    count:2,interval:.375,area:2.6,volume:.74,sound:'wind' as const,
    link:{next:'echo',when:'contact' as const,wait:.15,passive:true}}
  const second={...createSkill('回响','echo'),release:.54,count:1,path:'line' as const,speed:5,
    area:0,volume:.8,sound:'pulse' as const}
  const p=session.accepted
  session.propose({...p,actors:[{...p.actors[0],pos:pt(0,0)},{...p.actors[1],pos:pt(0,2.6)}],
    skills:[first,second],aim:pt(0,4)})
  session.accept()
  session.propose(modify(session.accepted,first.id,{sound:'off'}))
  session.cancel()
  const hit=session.accepted
  session.propose({...hit,actors:[hit.actors[0],{...hit.actors[1],pos:pt(0,-2.6)}]})
  session.accept()
  return {hit,miss:session.accepted}
}

export function audition(p:Project,engine:Runtime){
  return buildSequence(engine,p.skills,p.skills[0].id,p.actors,(_skill,_start,actors)=>({
    aim:p.aim,origins:[{...actors[0].pos,y:actors[0].height*.63}]
  }),p.graph?.edges,p.graph?.behaviors)
}
