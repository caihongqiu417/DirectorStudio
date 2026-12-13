import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {cueEdit} from '../sdk/cueEdit.js'
import {attachNode} from '../sdk/board.js'
import {actorAt,createSkill,emptyProject,projectSchema,pt,Session,type Project} from '../sdk/document.js'
import {buildSequence} from '../sdk/kit.js'
import {createRuntime} from '../sdk/runtime.js'

const engine=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
function base():Project{
  const p=emptyProject()
  p.skills=[{...createSkill('起手','wind'),action:'gather',pattern:'field',target:'self',
    count:1,release:1,area:1.4,effect:'none',look:{charge:'#ffaa55'}},createSkill('回响','echo')]
  p.actors=[actorAt(1,'astral',0,0,0),actorAt(2,'ranger',1,0,4)]
  p.aim=pt(0,8)
  p.graph={positions:{wind:{x:10,y:20}},edges:[{from:'wind',to:'echo',when:'contact',wait:.1,passive:true}]}
  return p
}
function change(p:Project,text:string,id='wind'){
  const edited=cueEdit(p,text,id)
  assert.ok(edited,text)
  return edited
}
const play=(p:Project)=>buildSequence(engine,p.skills,'wind',p.actors,(_s,_t,a)=>({
  origins:[{...a[0].pos,y:1}],aim:p.aim
}),p.graph?.edges,p.graph?.behaviors)

test('蓄力到一半往前冲3米，命中接原分支，改成第12帧也只挪这次突进',()=>{
  const p=base(),before=structuredClone(p)
  const q=change(p,'蓄力到一半往前冲3米')
  const move=q.skills.at(-1)!
  assert.deepEqual(p,before)
  assert.deepEqual(q.skills.slice(0,2),p.skills)
  assert.deepEqual(q.graph!.positions,p.graph!.positions)
  assert.deepEqual(q.graph!.edges,[...p.graph!.edges,{from:'wind',to:move.id,when:'start',wait:.5,passive:true}])
  assert.deepEqual(q.graph!.behaviors![move.id],{kind:'dash',distance:3,duration:.42,height:0})
  assert.equal(play(p).casts[0].contacts[0].target,-1)
  const seq=play(q)
  assert.deepEqual(seq.casts.map(c=>[c.skill.id,c.start]),[['wind',0],[move.id,.5],['echo',1.1]])
  assert.equal(seq.casts[0].origins[0].z,3)
  assert.equal(seq.sample(1).contacts[0].target,2)
  const expected=structuredClone(q)
  expected.graph!.edges[1].wait=.4
  assert.deepEqual(change(q,'让突进再早一点'),expected)
  assert.deepEqual(change(q,'把突进挪到第12帧'),expected)
})

test('起手0.2秒后加个护盾，护盾晚3帧，采用撤销重开后还能点选改同一条边',()=>{
  const p=change(base(),'这招第6帧向前冲3米')
  const session=new Session(p)
  const q=change(p,'起手0.2秒后加个护盾')
  const id=q.skills.at(-1)!.id
  assert.deepEqual(q.graph!.behaviors![id],{kind:'shield',duration:2})
  assert.deepEqual(play(q).casts.slice(1,3).map(c=>[c.behavior?.kind,c.start]),[['dash',.2],['shield',.2]])
  session.propose(q)
  session.propose(change(session.current,'护盾晚3帧'))
  const wanted=structuredClone(q)
  wanted.graph!.edges.at(-1)!.wait=.3
  assert.deepEqual(session.current,wanted)
  session.accept()
  session.undo()
  assert.deepEqual(session.current,p)
  session.redo()
  const restored=projectSchema.parse(JSON.parse(JSON.stringify(session.accepted)))
  assert.deepEqual(change(restored,'把护盾提前三帧',id),q)
})

test('同一招有两次突进时提示点选，改时不碰其他招、原命中与落空条件',()=>{
  const q=change(change(base(),'第六帧向前冲三米'),'起手时往前冲1米')
  const other=attachNode(q,'echo','start',{skill:createSkill('突进'),behavior:{kind:'dash',duration:1,distance:1,height:0}})
  const p=attachNode(other,'wind','miss',{skill:createSkill('护盾'),behavior:{kind:'shield',duration:1}})
  const before=structuredClone(p)
  assert.throws(()=>change(p,'让突进再早一点'),/点选/)
  assert.throws(()=>change(p,'护盾晚3帧'),/起手/)
  assert.deepEqual(p,before)
  const wanted=structuredClone(p)
  wanted.graph!.edges[2].wait=12/p.fps
  assert.deepEqual(change(p,'把突进挪到第12帧',p.skills[3].id),wanted)
})

test('逐帧以本作品帧率计时，保留旧稿的 link 和触发条件',()=>{
  for(const fps of [24,30,60] as const){
    const p=base()
    p.fps=fps
    delete p.graph
    p.skills[0].link={next:'echo',when:'contact',passive:true,wait:.1}
    const q=change(p,'这招第６帧向前冲３米')
    const r=change(q,'把突进挪到第十二帧')
    assert.equal(q.graph!.edges[1].wait,6/fps)
    assert.equal(r.graph!.edges[1].wait,12/fps)
    assert.deepEqual(r.graph!.edges[0],base().graph!.edges[0])
    assert.deepEqual(r.skills.slice(0,2),p.skills)
    assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(r))),r)
  }
})

test('不接管其他编辑，缺失、锁定、时间或距离越界时不能新增或改写节点',()=>{
  const p=base()
  for(const text of ['蓄力太久了','把突进拉远一点','命中后击飞','这招第6帧变红','不要起手就加护盾',
    '护盾持续3秒','蓄力到一半往前冲3米，然后横扫','让这招更快','向前冲3米'])
    assert.equal(cueEdit(p,text,'wind'),undefined,text)
  assert.throws(()=>change(p,'突进早一点'),/起手/)
  assert.throws(()=>change(p,'起手开盾','gone'),/点选/)
  for(const text of ['第1.5帧突进','起手-2秒后开盾','起手16秒后加护盾','蓄力到一半突进25米'])
    assert.throws(()=>change(p,text),/帧|时间|距离/)
  const q=change(p,'第6帧突进3米')
  q.locks.push({id:'wind',part:'casting'})
  const before=structuredClone(q)
  assert.throws(()=>change(q,'突进晚3帧'),/锁定/)
  assert.throws(()=>change(q,'起手加护盾'),/锁定/)
  assert.deepEqual(q,before)
})
