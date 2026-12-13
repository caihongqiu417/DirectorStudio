// 仅在示例中读取 SDK 和 WASM，声音合成器不依赖编辑器或引擎。
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {strict as assert} from 'node:assert'
import {Session,emptyProject,createSkill,modify,pt,projectSchema} from '../../sdk/document.ts'
import {createRuntime} from '../../sdk/runtime.ts'

export async function takes(out){
  const rt=await createRuntime(readFileSync(new URL('../../public/runtime.wasm',import.meta.url)))
  const session=new Session(emptyProject())
  const p=session.accepted
  const skill=createSkill('折光回声','refraction')
  const actors=[p.actors[0],{...p.actors[1],pos:pt(1.8,0)}]
  session.propose({...p,actors,skills:[skill]})
  assert.equal(session.accepted.skills.length,0)
  session.accept()
  session.propose(modify(session.accepted,skill.id,{sound:'off'}))
  session.cancel()
  assert.equal(session.accepted.skills[0].sound,'glass')
  session.propose(modify(session.accepted,skill.id,{
    sound:'glass',volume:.8,effect:'none',release:.8,count:1,range:6,path:'line',area:0,speed:8
  }))
  session.accept()
  function exportTake(name){
    const path=resolve(out,name+'.skillproject')
    writeFileSync(path,JSON.stringify(session.accepted,null,2))
    const project=projectSchema.parse(JSON.parse(readFileSync(path,'utf8')))
    const {actors,aim,skills:[s],fps}=project
    const origin={...actors[0].pos,y:1.1}
    const before=JSON.stringify(project)
    let previousShot=false,observedAt,contact
    for(let frame=0;frame<=fps*3;frame++){
      const result=rt.sample(s,actors,frame/fps,origin,aim)
      contact=result.contacts.find(c=>c.target>0&&!c.secondary)
      if(contact||(previousShot&&!result.shots.length)){
        observedAt=frame
        break
      }
      previousShot=!!result.shots.length
    }
    assert.equal(JSON.stringify(project),before)
    assert.ok(observedAt)
    const time=contact?.time??observedAt/fps
    const cues=[
      {kind:'charge',time:0,duration:s.release,seed:1383},
      {kind:'release',time:s.release,duration:.54,seed:45},
      {kind:'flight',time:s.release,duration:time-s.release,seed:123},
      {kind:contact?'contact':'miss',time,duration:contact ? .86 : .46,seed:782}
    ]
    return {name,origin,observedAt,contact:contact??null,volume:s.volume,cues}
  }
  const hit=exportTake('hit')
  session.propose({...session.accepted,actors:[actors[0],{...actors[1],pos:pt(1.8,5)}]})
  session.accept()
  const miss=exportTake('moved')
  assert.equal(hit.contact?.target,actors[1].id)
  assert.equal(miss.contact,null)
  return [hit,miss]
}
