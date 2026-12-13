import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {createSkill,timeline,pt,actorAt,emptyProject,Session,modify,changes} from '../sdk/document.js'
import {createRuntime} from '../sdk/runtime.js'
import {literals} from '../sdk/author.js'

test('高差、偏离身体的挂点、折返与无状态环绕均不能截掉尾迹',async()=>{
  const rt=await createRuntime(await readFile('public/runtime.wasm'))
  const aim={x:3,y:8,z:0},origin={x:0,y:1,z:0}
  const actors=[actorAt(1,'mage',0,0,0)]
  const base={...createSkill(),target:'ground' as const,path:'line' as const,speed:1,effect:'none' as const,count:1}
  for(const from of [origin,{x:-1,y:.6,z:2}]){
    const {span}=timeline(base,actors,aim,from)
    const f=rt.sample(base,actors,span,from,aim)
    assert.equal(f.contacts.length,1)
    assert.ok(span>=f.contacts[0].time+base.trail)
    if(from===origin)assert.ok(Math.abs(f.contacts[0].time-8.4157731)<.001)
    const back={...base,path:'return' as const}
    assert.ok(timeline(back,actors,aim,from).span>=base.release+2*(f.contacts[0].time-base.release)+base.trail)
  }
  const orbit={...base,target:'self' as const,path:'orbit' as const,duration:8}
  assert.equal(rt.sample(orbit,actors,6.5,origin,aim).shots.length,1)
  assert.ok(timeline(orbit,actors,aim).span>=8+orbit.release+orbit.trail)
})
test('采用、撤销、锁、过期提案和精确局改',()=>{
  const p=emptyProject(),s=createSkill()
  p.skills.push(s)
  const session=new Session(p)
  session.propose(modify(p,s.id,{hand:'left'}))
  assert.equal(session.accepted.skills[0].hand,'right')
  assert.throws(()=>session.propose(p,0))
  session.accept()
  assert.deepEqual(changes(s,session.current.skills[0]),['hand'])
  session.undo();assert.deepEqual(session.current,p)
  session.redo();assert.equal(session.current.skills[0].hand,'left')
  p.locks=[{id:s.id,part:'body'}]
  assert.throws(()=>modify(p,s.id,{color:'#61aabb'}))
  assert.throws(()=>modify(p,s.id,{count:2200}))
  assert.deepEqual(literals({base:s,creating:false,text:'只把尾迹延长半秒'}),{trail:1})
  assert.deepEqual(literals({base:s,creating:false,text:'把尾迹延长半秒，左手施放',only:'action'}),{hand:'left'})
  assert.equal(timeline(s,p.actors,pt(3,0)).span>0,true)
})
