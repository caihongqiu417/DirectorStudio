import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {actorAt,createSkill,pt} from '../sdk/document.js'
import {buildSequence,type GraphEdge} from '../sdk/kit.js'
import {createRuntime} from '../sdk/runtime.js'
import type {Behavior} from '../sdk/behavior.js'
import type {Entity,Skill} from '../sdk/model.js'

const runtime=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
const caster=actorAt(1,'astral',0,0,0)
const enemy=(id:number,z:number)=>actorAt(id,'ranger',1,0,z)
const bind=(s:Skill,_start:number,actors:Entity[])=>({
  aim:pt(0,10),origins:[{x:actors[0].pos.x,y:actors[0].pos.y+1,z:actors[0].pos.z+.25}],
})
const edge=(from:string,to:string,when:GraphEdge['when']='finish',wait=0,passive=false):GraphEdge=>
  ({from,to,when,wait,passive})
const node=(id:string,patch:Partial<Skill>={}):Skill=>({
  ...createSkill(id,id),pattern:'sweep',action:'sweep',target:'self',area:2.6,release:.25,recovery:.75,
  effect:'freeze',duration:2,count:1,interval:.5,...patch,
})
const dash:Behavior={kind:'dash',duration:1,distance:3,height:0}
const push:Behavior={kind:'push',duration:1,distance:2,height:0}
const launch:Behavior={kind:'launch',duration:1,distance:0,height:1.5}
const run=(codes:string,edges:GraphEdge[],behaviors:Record<string,Behavior>,actors:Entity[]=[caster,enemy(2,5)],
  first:Partial<Skill>={})=>buildSequence(runtime,codes.split('').map((id,i)=>node(id,i?{}:first)),
    codes[0],actors,(s,start,actors)=>behaviors[s.id]?{aim:pt(0,10),origins:[]}:bind(s,start,actors),edges,behaviors)
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b)

test('突进、回身、闪现从起动位置取样，后续出手挂点与近身接触使用真实落点',()=>{
  for(const kind of ['dash','return','blink'] as const){
    const seq=run('ab',[edge('a','b')],{a:{...dash,kind}})
    const [cue,cast]=seq.casts
    const landed=kind==='return'?0:3
    assert.deepEqual(cue.targets,[1])
    assert.equal(cue.passive,true)
    assert.equal(cue.span,kind==='blink'?1.32:1.2)
    assert.ok(seq.sample(cue.span-.01).layers.some(l=>l.cast===cue))
    assert.ok(!seq.sample(cue.span+.01).layers.some(l=>l.cast===cue))
    assert.equal(cast.start,1)
    near(cast.actors[0].pos.z,landed)
    near(cast.origins[0].z,landed+.25)
    assert.equal(cast.contacts[0].target,landed?2:-1)
    assert.equal(seq.sample(.5).actor,undefined)
    assert.equal(seq.sample(1).actor,cast)
    const mid=seq.sample(.5)
    near(mid.motion[0].pos.z,kind==='blink'?0:kind==='return'?3:1.5)
    assert.deepEqual([mid.contacts,mid.statuses,mid.layers[0].frame.shots],[[],[],[]])
    near(seq.sample(1).motion[0].distance,kind==='return'?6:3)
    near(seq.sample(seq.span).motion[0].pos.z,landed)
    assert.deepEqual(seq.sample(.5),mid)
  }
})

test('同时出手时位移先参与挂点计算，行为不占用施法动作，走动在落地后继续',()=>{
  const moving={...caster,velocity:pt(0,1)}
  const seq=run('abc',[edge('a','b','release'),edge('a','c','release')],
    {a:{kind:'delay',duration:2},c:dash},[moving,enemy(2,5)])
  assert.deepEqual(seq.casts.map(c=>c.skill.id),['a','b','c'])
  const cast=seq.casts.find(c=>c.skill.id==='b')!
  assert.equal(cast.start,0)
  assert.equal(seq.sample(.2).actor,cast)
  near(cast.actors[0].pos.z,seq.sample(.25).motion[0].pos.z)
  near(cast.origins[0].z,.25+3*.15625)
  near(seq.sample(.5).motion[0].pos.z,1.5)
  near(seq.sample(1.5).motion[0].pos.z,3.5)
  near(seq.sample(1.5).motion[0].distance,3.5)
  near(seq.sample(1.5).motion[0].velocity.z,1)
  near(moving.pos.z,0)
})

test('另一分支在角色起势中途闪现，出手坐标等到实际释放时读取',()=>{
  const seq=run('abc',[edge('a','b','release'),edge('a','c','release',.1)],
    {a:{kind:'delay',duration:1},c:{...dash,kind:'blink',duration:.1}})
  assert.deepEqual(seq.casts.map(c=>[c.skill.id,c.start]),[['a',0],['b',0],['c',.1]])
  assert.equal(seq.sample(.15).actor?.skill.id,'b')
  near(seq.sample(.15).motion[0].pos.z,0)
  near(seq.sample(.2).motion[0].pos.z,3)
  near(seq.casts[1].origins[0].z,3.25)
  assert.equal(seq.casts[1].contacts[0].target,2)
  assert.equal(seq.sample(.25).contacts[0].shot,32)
})

test('击飞和击退在真实命中时并发，作用于多名命中敌人，排除后方近敌、免疫者和同伴',()=>{
  const actors=[caster,enemy(2,2),enemy(3,-.3),{...enemy(4,.8),immune:true},actorAt(5,'ember',0,0,1),enemy(6,1.5)]
  const before=structuredClone(actors)
  const seq=run('abcd',[edge('a','b','contact'),edge('a','c','contact'),edge('b','d')],
    {b:launch,c:push},actors)
  for(const cast of seq.casts.slice(1,3)){
    assert.equal(cast.start,.25)
    assert.deepEqual(cast.targets,[2,6])
    assert.deepEqual(cast.contacts,[])
  }
  const mid=seq.sample(.75)
  assert.equal(mid.actor?.skill.id,'a')
  assert.deepEqual(mid.statuses.map(s=>s.target),[2,6])
  assert.ok(mid.contacts.every(c=>c.shot===0))
  for(const [i,actor] of actors.entries()){
    const hit=[2,6].includes(actor.id)
    near(mid.motion[i].pos.y,hit?1.5:0)
    near(mid.motion[i].pos.z,actor.pos.z+(hit?1.5:0))
    near(seq.sample(1.25).motion[i].pos.y,0)
    near(seq.casts[3].actors[i].pos.z,actor.pos.z+(hit?2:0))
  }
  assert.equal(seq.casts[3].start,1.25)
  assert.deepEqual(seq.casts[3].contacts.map(c=>[c.target,c.immune]),[[4,true]])
  assert.deepEqual(actors,before)
  assert.deepEqual(seq.sample(.75),mid)
})

test('直接试放时选最近可用敌人，明确落空后不把位移转给旁人',()=>{
  const actors=[caster,enemy(2,-2),enemy(3,-.5),{...enemy(4,-.25),immune:true}]
  const direct=run('abc',[edge('a','b','contact'),edge('a','c','miss')],{a:push},actors)
  assert.deepEqual(direct.casts.map(c=>[c.skill.id,c.start]),[['a',0],['b',0]])
  assert.deepEqual(direct.casts[0].targets,[3])
  near(direct.sample(1).motion[2].pos.z,-2.5)
  const timer=run('ab',[edge('a','b')],{a:{kind:'delay',duration:.4},b:launch},actors)
  assert.deepEqual(timer.casts[1].targets,[3])
  const missed=run('abcd',[edge('a','b','miss'),edge('b','c','contact'),edge('b','d','miss')],
    {b:push,d:{kind:'delay',duration:.5}},actors)
  assert.deepEqual(missed.casts.map(c=>c.skill.id),['a','b','d'])
  assert.deepEqual(missed.casts[1].targets,[])
  assert.deepEqual(missed.sample(1).motion.map(m=>m.pos),actors.map(a=>a.pos))
})

test('延时延续触发当刻的实际目标，不纳入随后其他弹次才碰到的敌人',()=>{
  const actors=[caster,enemy(2,1),{...enemy(3,4),velocity:pt(0,-4)}]
  const seq=run('abc',[edge('a','b','contact',.25),edge('b','c')],
    {b:{kind:'delay',duration:.5},c:launch},actors,{count:2,effect:'none'})
  assert.deepEqual(seq.casts[0].contacts.filter(c=>c.target===3).map(c=>c.time),[.75])
  assert.equal(seq.casts[2].start,1)
  assert.deepEqual(seq.casts[2].targets,[2])
  near(seq.sample(1.5).motion[1].pos.y,1.5)
  near(seq.sample(1.5).motion[2].pos.y,0)
})

test('行为节点仅用时钟和位移，不调用弹道内核，不产生状态或假接触',()=>{
  const sequence=buildSequence({sample(){throw Error('行为不应调用弹道内核')}},
    [node('a'),node('b'),node('c')],'a',[caster,enemy(2,2)],()=>({aim:pt(0,10),origins:[]}),
    [edge('a','b','release',.25),edge('a','c')],
    {a:{kind:'delay',duration:1},b:{kind:'shield',duration:.5},c:dash})
  assert.deepEqual(sequence.casts.map(c=>[c.start,c.targets]),[[0,[]],[.25,[1]],[1,[1]]])
  assert.equal(sequence.last,0)
  assert.deepEqual(sequence.casts.map(c=>c.span),[1,.5,1.2])
  assert.equal(sequence.span,2.2)
  for(const fps of [24,30,60]){
    for(let i=0;i<=2*fps;i++){
      const frame=sequence.sample(i/fps)
      assert.equal(frame.actor,undefined)
      assert.deepEqual([frame.contacts,frame.statuses],[[],[]])
      assert.ok(frame.layers.every(l=>!l.frame.shots.length&&!l.frame.statuses.length&&!l.frame.contacts.length))
    }
  }
  assert.throws(()=>run('a',[],{b:dash}),/不存在/)
  assert.throws(()=>run('a',[],{a:{...dash,duration:0}}),/行为参数/)
})
