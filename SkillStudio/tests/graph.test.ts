import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {
  actorAt,buildSequence,createRuntime,createSkill,emptyProject,projectSchema,pt,Session,
  validateEdges,type GraphEdge,type Skill,type Sequence,
} from '../sdk/index.js'

const engine=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
const caster=actorAt(1,'astral',0,0,0)
const front=actorAt(2,'ranger',1,0,1.8),rear=actorAt(2,'ranger',1,0,-1.8)
const bind=()=>({aim:pt(0,4),origins:[{x:0,y:1,z:.4}]})
const node=(id:string,change:Partial<Skill>={}):Skill=>({
  ...createSkill(id,id),action:'sweep',pattern:'sweep',area:2.6,target:'self',path:'line',
  release:.25,recovery:.75,count:1,interval:.5,effect:'none',...change,
})
const edge=(from:string,to:string,when:GraphEdge['when']='finish',passive=false,wait=0):GraphEdge=>
  ({from,to,when,passive,wait})
const nodes='abcdefgh'.split('').map(id=>node(id))
const run=(edges?:GraphEdge[],skills=nodes,opponent=front,first='a')=>
  buildSequence(engine,skills,first,[caster,opponent],bind,edges)
const order=(seq:Sequence)=>seq.casts.map(c=>[c.skill.id,c.start,c.passive])

test('连线验证覆盖孤立节点和未播放的子图，拒绝多入口、重复、悬空、环和无效参数',()=>{
  const a=edge('a','b')
  assert.doesNotThrow(()=>validateEdges(nodes,[a,edge('a','c'),edge('d','e')]))
  assert.throws(()=>validateEdges([node('a'),node('a')],[]),/重复/)
  assert.throws(()=>validateEdges(nodes,[a,{...a,when:'miss'}]),/重复/)
  assert.throws(()=>validateEdges(nodes,[a,edge('d','b')]),/一条输入/)
  assert.throws(()=>validateEdges(nodes,[edge('q','a')]),/不存在/)
  assert.throws(()=>validateEdges(nodes,[edge('a','q')]),/不存在/)
  assert.throws(()=>validateEdges(nodes,[edge('a','a')]),/循环/)
  assert.throws(()=>run([a,edge('f','g'),edge('h','f'),edge('g','h')]),/循环/)
  for(const wait of [NaN,Infinity,-.01,15.01])assert.throws(()=>validateEdges(nodes,[{...a,wait}]),/等待时间/)
  assert.throws(()=>validateEdges(nodes,[{...a,when:'unknown'} as unknown as GraphEdge]),/触发条件/)
  assert.throws(()=>validateEdges(nodes,[{...a,passive:0} as unknown as GraphEdge]),/被动/)
})

test('未传图沿用旧联动，空图覆盖旧联动，指定入口可单独试放子树',()=>{
  const skills=[node('a',{link:{next:'b',when:'release',wait:.125,passive:true}}),...nodes.slice(1)]
  const before=structuredClone(skills)
  const graph=[edge('a','c'),edge('c','d'),edge('e','f')]
  assert.deepEqual(order(run(undefined,skills)),[['a',0,false],['b',.375,true]])
  assert.deepEqual(order(run([],skills)),[['a',0,false]])
  assert.deepEqual(order(run(graph,skills)),[['a',0,false],['c',1,false],['d',2,false]])
  assert.deepEqual(order(run(graph,skills,front,'c')),[['c',0,false],['d',1,false]])
  assert.deepEqual(skills,before)
})

test('同一图换位或免疫后只走落空支路，保留无条件接招',()=>{
  const graph=[edge('a','b','contact',true),edge('a','c','miss',true,.125),edge('a','d')]
  const hit=run(graph)
  assert.deepEqual(order(hit),[['a',0,false],['b',.25,true],['d',1,false]])
  assert.equal(hit.reason,'')
  for(const opponent of [rear,{...front,immune:true}]){
    const miss=run(graph,nodes,opponent)
    assert.deepEqual(order(miss),[['a',0,false],['c',.375,true],['d',1,false]])
    assert.equal(miss.reason,'')
    assert.equal(run([graph[0]],nodes,opponent).reason,'未满足下一招的触发条件')
  }
})

test('主动分支按请求时刻串行，同刻并发的被动分支不占动作，后代可先于兄弟触发',()=>{
  const graph=[
    edge('a','b','finish'),edge('a','c','release',false,.25),
    edge('a','d','release',true),edge('a','e','release',true),
    edge('d','f','finish',true),edge('e','g','contact',true),edge('c','h','finish'),
  ]
  const seq=run(graph)
  assert.deepEqual(order(seq),[
    ['a',0,false],['d',.25,true],['e',.25,true],['g',.5,true],['c',1,false],
    ['f',1.25,true],['b',2,false],['h',3,false],
  ])
  const frame=seq.sample(1.25)
  assert.equal(frame.actor?.skill.id,'c')
  assert.equal(frame.layers.length,6)
  assert.equal(frame.contacts.length,5)
  assert.equal(new Set(frame.contacts.map(c=>c.shot)).size,5)
  assert.equal(seq.sample(2).actor?.skill.id,'b')
  assert.equal(seq.sample(seq.span+.01).layers.length,0)
  assert.deepEqual(seq.sample(1.25),frame)
})

test('并发技能提供额外印记后，原招下一次接触达标并激活后续分支',()=>{
  const shared:Partial<Skill>={effect:'freeze',mark:'一起叠层',duration:3,stacks:3}
  const skills=[node('a',{...shared,count:2}),node('b',shared),node('c')]
  const active=edge('a','c','active',true,.125)
  assert.equal(run([active],skills).casts.length,1)
  const seq=run([active,edge('a','b','release',true)],skills)
  assert.deepEqual(order(seq),[['a',0,false],['b',.25,true],['c',.875,true]])
  assert.equal(seq.sample(.749).statuses[0].active,false)
  assert.equal(seq.sample(.75).statuses[0].active,true)
  assert.equal(seq.sample(.75).statuses[0].stacks,3)
  assert.equal(seq.sample(seq.span).statuses.length,0)
})

test('一条主动分支因控制中止时，被动和解冻后的其他分支继续',()=>{
  const self=node('a',{pattern:'flight',target:'self',effect:'freeze',duration:2})
  const seq=run([
    edge('a','b'),edge('a','c','finish',true,.125),edge('a','d','finish',false,1.25),
  ],[self,...nodes.slice(1)])
  assert.equal(seq.reason,'冰冻中')
  assert.deepEqual(order(seq),[['a',0,false],['c',1.125,true],['d',2.25,false]])
  assert.deepEqual(order(run([edge('a','c'),edge('a','b')])),[['a',0,false],['c',1,false],['b',2,false]])
})

test('图连线和坐标一起预览、取消、采用、撤销、重做和重新打开',()=>{
  const session=new Session({...emptyProject(),skills:nodes.slice(0,3)})
  const graph={edges:[edge('a','b','contact'),edge('a','c','miss')],positions:{a:{x:50,y:10},b:{x:340,y:40}}}
  const changed={...session.accepted,graph}
  session.propose(changed)
  assert.equal(session.accepted.graph,undefined)
  session.cancel()
  assert.equal(session.current.graph,undefined)
  session.propose(changed)
  session.accept()
  session.undo()
  assert.equal(session.current.graph,undefined)
  session.redo()
  const restored=projectSchema.parse(JSON.parse(JSON.stringify(session.current)))
  assert.deepEqual(restored.graph,graph)
  assert.deepEqual(order(run(restored.graph.edges,restored.skills)),[['a',0,false],['b',1,false]])
  assert.throws(()=>session.propose({...restored,skills:restored.skills.slice(0,2)}),/不存在/)
  assert.equal(session.pending,false)
})
