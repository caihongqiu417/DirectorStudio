import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {actorAt,pt,buildSequence,createRuntime,createSkill,checkCast,actionState,type Skill} from '../sdk/index.js'
const runtime=await createRuntime(await readFile('public/runtime.wasm'))
const caster=actorAt(1,'a',0,0,0),target=actorAt(2,'b',1,3,0)
const first:Skill={...createSkill('首段','a'),effect:'freeze',duration:4,stacks:2,mark:'test',action:'cast',path:'line',count:1,
  release:.3,recovery:.5,interval:0,speed:8,cooldown:2,link:{next:'b',passive:false,wait:0,when:'contact'}}
const second:Skill={...first,id:'b',link:{next:'c',passive:true,wait:.3,when:'active'}}
const third:Skill={...first,id:'c',target:'self',effect:'haste',stacks:1,link:undefined}
const bind=()=>({origins:[{x:0,y:.92,z:0}],aim:pt(3,0)})
test('跨招共享印记，未收势不抢占，控制与被动可共存，回拖稳定',()=>{
  const combo=buildSequence(runtime,[first,second,third],'a',[caster,target],bind)
  assert.equal(combo.casts.length,3)
  assert.equal(combo.casts[1].start,.8)
  assert.equal(combo.casts[2].passive,true)
  const middle=combo.sample(1.6)
  assert.equal(middle.statuses[0].active,true)
  assert.equal(middle.statuses[0].stacks,2)
  assert.equal(actionState(middle.statuses,2,1.6).speed,0)
  assert.equal(checkCast(first,1,1.6,combo.casts,[]),'cooldown')
  assert.equal(checkCast(first,2,1.6,[],middle.statuses),'frozen')
  assert.equal(combo.sample(2.6).statuses.length,2)
  assert.equal(combo.sample(combo.span).statuses.length,0)
  assert.deepEqual(combo.sample(1.6),middle)
})
test('免疫不触发被动、过期后重新计数、循环停止',()=>{
  const run=(a:Skill,b:Skill,immune=false)=>buildSequence(runtime,[a,b,third],'a',[caster,{...target,immune}],bind)
  assert.equal(run(first,second,true).casts.length,1)
  assert.equal(run({...first,duration:.2},second).casts.length,2)
  assert.equal(run(first,{...second,link:{next:'a',when:'finish',passive:true,wait:.2}}).reason,'已完成一轮循环')
  assert.equal(run(first,{...second,mark:'another'}).casts.length,2)
})
test('联动第二招不会让定身中的目标瞬移，解除后的路程连续',()=>{
  const slowTarget={...target,velocity:pt(0,.55)}
  const a:Skill={...first,path:'home',stacks:1,duration:2,link:{when:'contact',next:'c',passive:true,wait:0}}
  const combo=buildSequence(runtime,[a,third],'a',[caster,slowTarget],bind)
  const impact=combo.casts[0].contacts[0].time
  const stopped=combo.sample(impact+.1).motion[1]
  const after=combo.sample(impact+2.5).motion[1]
  assert.equal(combo.casts[1].actors[1].velocity.z,0)
  assert.deepEqual(combo.sample(impact+1.95).motion[1],stopped)
  assert.ok(Math.abs(after.pos.z-stopped.pos.z-.275)<1e-6)
  assert.ok(Math.abs(after.distance-stopped.distance-.275)<1e-6)
})

function pulse(id:string,patch:Partial<Skill>={}):Skill{
  return {...createSkill(id,id),action:'sweep',pattern:'field',target:'self',path:'line',
    count:1,release:.5,recovery:.5,effect:'none',area:1,cooldown:1,...patch}
}
test('每次脉冲按当时的全局位移重新判定，回拖后的图层、接触点和运动一致',()=>{
  for(const pattern of ['field','sweep'] as const){
    const freeze=pulse('pause',{effect:'freeze',duration:.75})
    const actors=[caster,{...target,pos:pt(1,0),velocity:pt(4,0)}]
    const run=(area:number)=>buildSequence(runtime,[freeze,pulse('echo',{pattern,count:2,interval:1,area})],
      'pause',actors,bind,[{from:'pause',to:'echo',when:'active',passive:true,wait:0}])
    const seq=run(1),end=seq.sample(2)
    assert.equal(end.motion[1].pos.x,4)
    assert.deepEqual(end.contacts.map(c=>[c.shot,c.target,c.time]),[[0,2,.5],[32,2,1],[33,-1,2]])
    const layer=end.layers.find(l=>l.cast.skill.id==='echo')!
    assert.deepEqual(layer.frame.contacts.map(c=>[c.shot,c.target,c.time]),[[0,2,.5],[1,-1,1.5]])
    assert.equal(layer.frame.motion![1].pos.x,4)
    assert.equal(seq.sample(1.25).motion[1].velocity.x,4)
    assert.equal(seq.sample(1.999).contacts.length,2)
    assert.deepEqual(seq.sample(2),end)
    const wide=run(4).sample(2)
    assert.equal(wide.contacts.at(-1)?.pos.x,4)
    assert.equal(wide.contacts.at(-1)?.target,2)
  }
})

test('普通分支起势期间另一分支冻结目标，出手快照和命中分支使用冻结后的位置',()=>{
  const run=(freeze:boolean)=>buildSequence(runtime,[
    pulse('open'),pulse('long',{release:1.5,area:2}),
    pulse('stop',{release:.25,area:2,effect:freeze?'freeze':'none',duration:2}),
    pulse('hit'),pulse('miss'),
  ],'open',[caster,{...target,pos:pt(1,0),velocity:pt(2,0)}],bind,[
    {from:'open',to:'long',when:'release',passive:true,wait:0},
    {from:'open',to:'stop',when:'release',passive:true,wait:.25},
    {from:'long',to:'hit',when:'contact',passive:true,wait:0},
    {from:'long',to:'miss',when:'miss',passive:true,wait:0},
  ])
  for(const freeze of [false,true]){
    const seq=run(freeze),frame=seq.sample(2)
    assert.deepEqual(seq.casts.map(c=>c.skill.id),['open','long','stop',freeze?'hit':'miss'])
    assert.equal(seq.casts[1].actors[1].pos.x,frame.motion[1].pos.x)
    assert.equal(frame.motion[1].pos.x,freeze?2:4)
    assert.equal(frame.contacts.find(c=>c.shot===32)?.target,freeze?2:-1)
  }
})

test('用完整施放计划回拖，未来的动作和冷却不能封住当前空档',()=>{
  const a=pulse('open'),b=pulse('later'),c=pulse('other')
  const seq=buildSequence(runtime,[a,b,c],a.id,[caster,target],bind,
    [{from:a.id,to:b.id,when:'finish',passive:false,wait:2}])
  const reason=(s:Skill,time:number)=>checkCast(s,caster.id,time,seq.casts,seq.sample(time).statuses)
  assert.equal(reason(b,3.25),'cooldown')
  assert.equal(reason(c,3),'occupied')
  assert.equal(reason(b,4),undefined)
  assert.equal(reason(b,2),undefined)
  assert.equal(reason(c,2),undefined)
})
