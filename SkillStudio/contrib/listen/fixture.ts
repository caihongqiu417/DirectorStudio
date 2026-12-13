import {homedir as reviewHome} from 'node:os'
import { Session, createSkill, emptyProject, modify, pt } from '../../sdk/document.js'
export const output=reviewHome() + '/Documents/SkillStudioDev/contrib/listen'

/** 从空会话新增一段，然后改成六次出手。每一步都和宿主使用相同的候选事务。 */
export function editFixture() {
  const session=new Session(emptyProject())
  session.propose({...session.current,skills:[createSkill('弦扣','phrase')]})
  session.accept()
  session.propose(modify(session.current,'phrase',{count:6,interval:.275,release:.55,recovery:.7,
    volume:.49,sound:'glass',range:8,speed:9,effect:'none',area:0,path:'line',bend:0,lift:0}))
  session.accept()
  const hit=session.accepted
  session.propose({...hit,actors:hit.actors.map((a,i)=>i?{...a,pos:pt(18,i*2)}:a)})
  const miss=session.current
  session.cancel()
  return {hit,miss}
}
