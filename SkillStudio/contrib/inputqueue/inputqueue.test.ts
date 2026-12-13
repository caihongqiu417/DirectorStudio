import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import test from 'node:test'
import {createRuntime} from '../../sdk/runtime.js'
import {createSkill,emptyProject,Session,pt,projectSchema,actionDuration,type Project} from '../../sdk/document.js'
import {bindSlot,composeSlots,unbindSlot} from '../../sdk/loadout.js'
import {chainTime} from '../../sdk/combat.js'
import type {Skill,Status} from '../../sdk/model.js'
import {createInputQueue,type Decision,type InputQueueOptions,type Press} from './index.js'

const engine=await createRuntime(readFileSync(new URL('../../public/runtime.wasm',import.meta.url)))
const strike=(id:string,chain=.49,cooldown=0):Skill=>({
  ...createSkill(id,id),melee:{kind:'basic',chain},action:'sweep',target:'self',pattern:'sweep',
  release:.35,recovery:.4,count:1,area:2,effect:'none',cooldown
})
const shot=(id:string,cooldown=0):Skill=>({...createSkill(id,id),count:1,release:.5,recovery:.6,cooldown,effect:'none'})
function work(...skills:Skill[]){
  const session=new Session(emptyProject())
  const [a,b]=session.current.actors
  const base={...session.current,actors:[{...a,id:19,pos:pt(0,0)},{...b,id:81,pos:pt(1.4,0)}],skills,aim:pt(1.4,0)}
  let p:Project=base
  for(const [i,s] of skills.entries())p=bindSlot(p,s.id,(['ultimate','basic','skill'] as const)[i%3])
  session.propose(p);session.accept()
  return session.accepted
}
function setup(p=work(strike('a'),shot('b')),options:InputQueueOptions={}){
  const q=createInputQueue(p,engine,options),ids=p.slots!.map(s=>s.id)
  const press=(id:string,index:number,at:number)=>({id,slotId:ids[index],at})
  function at(id:string,index:number,t:number){
    assert.equal(q.enqueue(press(id,index,t)),'queued')
    return q.advance(t)
  }
  return {q,ids,at,press}
}
const kind=(e:Decision)=>e.kind==='rejected'?e.reason:e.kind
function started(e:Decision){
  assert.ok(e?.kind==='started',JSON.stringify(e))
  return e
}
function near(a:number,b:number){assert.ok(Math.abs(a-b)<1e-8,a+' != '+b)}
const freeze=(start:number,end:number,effect:Status['effect']='freeze'):Status=>({
  target:19,start,end,active:true,stacks:1,effect
})

test('起手、未开放、提前输入、开窗和收势后重起',()=>{
  const {q,at,ids}=setup()
  assert.equal(started(at('1',0,0)[0]).mode,'start')
  assert.deepEqual(q.window(ids[1]),{open:.49,end:.75,previous:'a',cooldownUntil:0})
  assert.equal(kind(at('2',1,.339)[0]),'tooEarly')
  assert.equal(kind(at('3',1,.34)[0]),'buffered')
  assert.equal(q.buffered?.due,.49)
  assert.deepEqual(q.advance(.489),[])
  const event=started(q.advance(.9)[0])
  assert.equal(event.at,.49)
  assert.equal(event.input.at,.34)
  assert.equal(event.mode,'chain')
  assert.equal(event.play.sequence.casts[0].skill.id,'b')
  assert.deepEqual(q.advance(.9),[])
  assert.equal(started(at('4',0,2)[0]).mode,'start')
  const direct=setup()
  direct.at('1',0,0)
  assert.equal(started(direct.at('2',1,.49)[0]).mode,'chain')
})
test('预录乱序、同一输入重复投递、相同时间多次推进',()=>{
  const {q,press}=setup()
  const input=press('late-first',1,4.47)
  assert.equal(q.enqueue(input),'queued')
  assert.equal(q.enqueue(input),'duplicate')
  assert.equal(q.enqueue(press('first',0,4)),'queued')
  input.at=99
  assert.equal(q.advance(3.99).length,0)
  const events=q.advance(5)
  assert.deepEqual(events.map(kind),['started','buffered','started'])
  near(events[2].at,4.49)
  assert.equal(q.enqueue(press('late-first',1,4.47)),'duplicate')
  assert.equal(q.enqueue(press('stale',1,4.99)),'late')
  assert.equal(q.advance(5).length,0)
  assert.throws(()=>q.advance(4.9),RangeError)
  assert.throws(()=>q.enqueue(press('bad',0,NaN)),RangeError)
})
test('后来的有效提前输入可替换上一条，错误输入不会清空待接招',()=>{
  const {q,at}=setup(work(strike('a'),shot('b'),shot('c')))
  at('first',0,0)
  at('second',1,.38)
  assert.deepEqual(at('third',2,.42).map(kind),['replaced','buffered'])
  assert.equal(q.enqueue({id:'bad',slotId:'missing',at:.43}),'unbound')
  assert.equal(started(q.advance(.5)[0]).entry,'c')
  assert.equal(q.buffered,undefined)
})
test('受控既在按下也在兑现检查，拒绝不扣冷却，同秒解控可用',()=>{
  const {q,at,ids}=setup(work(strike('a'),shot('b',3)),{statesAt:()=>[freeze(.36,.37),freeze(.48,.7)]})
  at('first',0,0)
  assert.equal(kind(at('blocked',1,.36)[0]),'frozen')
  assert.equal(kind(at('wait',1,.4)[0]),'buffered')
  const denied=q.advance(.69)
  assert.deepEqual(denied.map(kind),['frozen'])
  near(denied[0].at,.49)
  assert.equal(q.window(ids[1])!.cooldownUntil,0)
  near(started(at('now',1,.7)[0]).cooldownUntil,3.7)
})
test('与 SDK 的沉默规则一致，类别不改动作，其他演员或未激活的控制无效',()=>{
  const {at}=setup(undefined,{statesAt:()=>[freeze(0,3,'silence'),{...freeze(0,4),target:81},{...freeze(0,4),active:false}]})
  assert.equal(kind(at('spell-as-basic',1,0)[0]),'silenced')
  assert.equal(kind(at('strike-as-ultimate',0,0)[0]),'started')
})
test('当前表演内核实际产生的冻结阻止下一次起势',()=>{
  const a={...shot('a'),effect:'freeze' as const,target:'self' as const,duration:2}
  const {at}=setup(work(a,strike('b')))
  const run=started(at('1',0,5)[0])
  assert.ok(run.play.sequence.casts[0].contacts.some(c=>c.target===19))
  assert.equal(kind(at('2',1,6)[0]),'frozen')
  assert.equal(kind(at('3',1,7.5)[0]),'started')
})
test('同招不同位置冷却互不影响，计时从实际起手开始',()=>{
  const p=work(strike('a',.49,2),shot('b'))
  const repeated=bindSlot(p,'a','ultimate')
  const {at,ids,q}=setup(repeated)
  at('1',0,0)
  assert.equal(kind(at('2',0,.5)[0]),'cooldown')
  assert.equal(started(at('3',2,.5)[0]).cooldownUntil,2.5)
  assert.equal(q.window(ids[0])?.cooldownUntil,2)
  assert.equal(q.window(ids[2])?.cooldownUntil,2.5)
  assert.equal(kind(at('4',0,2)[0]),'started')
  const shared=setup(repeated,{cooldownBy:'entry'})
  shared.at('1',0,0)
  assert.equal(kind(shared.at('2',2,1)[0]),'cooldown')
})
test('换绑保留稳定位置和原冷却，旧输入作废，换绑后按实际动作重新求接招时刻',()=>{
  const p=work(strike('a',.49,2),shot('b'),strike('c'))
  const before=structuredClone(p),{q,at,ids,press}=setup(p)
  at('1',0,0);at('2',1,.42)
  q.enqueue(press('future',1,3))
  let next=bindSlot(p,'c','ultimate',undefined,ids[1])
  assert.deepEqual(q.setProject(next).map(kind),['rebound','rebound'])
  assert.equal(q.advance(.49).length,0)
  next=bindSlot(next,'b','basic',undefined,ids[0])
  q.setProject(next)
  assert.equal(kind(at('3',0,.8)[0]),'cooldown')
  assert.equal(started(at('4',0,2)[0]).play.sequence.casts[0].skill.id,'b')
  near(q.window(ids[1])!.open,2+chainTime(p.skills[1],p.skills[2]))
  q.setProject(unbindSlot(next,ids[1]))
  assert.equal(q.enqueue(press('removed',1,3)),'unbound')
  assert.deepEqual(p,before)
})
test('跨动作窗口逐对计算，连发、腾空、旋转及外部动捕不提前截断',()=>{
  const p=work({...shot('series'),count:3,interval:.2},strike('hit'),shot('flight'))
  const {at,q,ids}=setup(p)
  at('s',0,0)
  near(q.window(ids[1])!.open,1.06)
  near(q.window(ids[2])!.open,1.5)
  assert.equal(kind(at('too-soon',2,1)[0]),'tooEarly')
  assert.equal(kind(at('early-hit',1,1)[0]),'buffered')
  near(started(q.advance(1.1)[0]).at,1.06)
  for(const current of [
    {...shot('jump'),action:'leap' as const},
    {...strike('spin'),spin:1.2,duration:2},
    {...shot('import'),animation:{source:'clip',index:0,start:0,end:2,speed:1}}
  ]){
    const p=work(shot('temp'),strike('next'))
    p.skills[0]={...current,id:'temp'}
    if(current.animation)p.motions=[{id:'clip',filename:'take.bvh',data:'AA=='}]
    const a=setup(p)
    a.at('one',0,0)
    near(a.q.window(a.ids[1])!.open,actionDuration(current))
  }
})
test('插在自动后续之前，保留已出手的被动分支且不执行旧的主动段',()=>{
  const p=work(strike('a'),shot('later'),shot('fx'),shot('manual'))
  p.graph={positions:{},edges:[
    {from:'a',to:'later',when:'finish',passive:false,wait:0},
    {from:'a',to:'fx',when:'release',passive:true,wait:.25}]}
  const {q,at}=setup(p)
  const original=started(at('start',0,0)[0])
  assert.equal(original.play.sequence.casts.length,3)
  at('insert',3,.39)
  const next=started(q.advance(.51)[0])
  assert.equal(next.at,.49)
  assert.deepEqual(next.retained?.sequence.casts.map(c=>c.skill.id),['a','fx'])
  assert.equal(q.live().length,2)
  assert.deepEqual(q.live()[0].sequence.sample(.7).layers.map(l=>l.cast.skill.id),['a','fx'])
  assert.deepEqual(p.graph.edges.map(e=>e.to),['later','fx'])
})
test('组合副本入口照常接入，已经开始的下一个主动段自己决定窗口',()=>{
  const source=work(strike('a'),strike('b',.68))
  const p=composeSlots(source,source.slots!.map(s=>s.id))
  const combined=bindSlot(p,p.skills[source.skills.length].id,'skill')
  const {q,at,ids}=setup(combined)
  const run=started(at('begin',2,0)[0]).play
  assert.deepEqual(run.sequence.casts.map(c=>c.start),[0,.49])
  q.advance(.5)
  near(q.window(ids[0])!.open,1.17)
  assert.equal(kind(at('early',0,.51)[0]),'tooEarly')
  near(started(at('yes',0,1.18)[0]).at,1.18)
})
test('失败回调不扣冷却，不会重放同一条输入',()=>{
  const {q,at,ids,press}=setup(work(shot('s',4)),{bind(){throw Error('没有挂点')}})
  assert.equal(kind(at('once',0,0)[0]),'failed')
  assert.equal(q.enqueue(press('once',0,0)),'duplicate')
  assert.equal(q.window(ids[0])!.cooldownUntil,0)
  assert.equal(q.live().length,0)
})
test('同一条录制输入在不同轮询帧率和大跳帧下产生相同时间表',()=>{
  const p=work(strike('a'),shot('b'),strike('c'))
  const trace:Press[]=[0,.12,.41,.51,1.1,1.5,2.4,3.5].map((at,i)=>({id:String(i),slotId:p.slots![i%3].id,at}))
  const replay=(fps:number)=>{
    const {q}=setup(p)
    for(const e of trace)q.enqueue(e)
    const events:Decision[]=[]
    for(let t=0;t<5;t+=1/fps)events.push(...q.advance(t))
    events.push(...q.advance(5))
    return events.map(e=>[kind(e),e.input.id,e.at,e.entry])
  }
  for(const fps of [24,30,60,120])assert.deepEqual(replay(fps),replay(.2))
})


test('按绝对秒兑现，不因 0.2 + 0.4 略大于十进制时钟而漏掉当帧',()=>{
  const {q,at}=setup(work(strike('a',.4),shot('b')))
  at('one',0,.2)
  assert.equal(kind(at('two',1,.5)[0]),'buffered')
  const pressed=q.advance(.6)
  assert.equal(pressed.length,1)
  near(started(pressed[0]).at,.6)
})
test('只含行为的入口不按占位动作收费时长，延迟到下段前可以换招',()=>{
  const p=work(shot('timer'),strike('step'),shot('other'))
  p.graph={positions:{},edges:[{from:'timer',to:'step',when:'finish',wait:0,passive:false}],
    behaviors:{timer:{kind:'delay',duration:.5}}}
  const {at,q,ids}=setup(p)
  const timer=started(at('one',0,0)[0])
  assert.deepEqual(timer.play.sequence.casts.map(c=>c.start),[0,.5])
  assert.equal(q.window(ids[2])!.open,0)
  const inserted=started(at('two',2,.25)[0])
  assert.deepEqual(inserted.retained?.sequence.casts.map(c=>c.skill.id),['timer'])
})
test('用全局秒数取首发快照和挂点，不把预先计算的后续当作已经开始',()=>{
  const p=work(shot('a'),strike('b'),shot('c'))
  p.graph={positions:{},edges:[{from:'a',to:'b',when:'finish',wait:.3,passive:false}]}
  const seen:number[]=[],snapshots:number[]=[]
  const {at,q,ids}=setup(p,{actorsAt(t){snapshots.push(t);return p.actors},bind(s,t,a){
    seen.push(t);return {origins:[{...a[0].pos,y:1}],aim:p.aim}
  }})
  const a=started(at('first',0,2)[0])
  assert.equal(snapshots[0],2.5)
  assert.equal(seen[0],2)
  near(seen[1],2+chainTime(p.skills[0],p.skills[1])+.3)
  assert.equal(q.window(ids[2])!.previous,'a')
  assert.equal(a.play.sequence.casts[1].skill.id,'b')
})

test('同行为同时间输入按到达顺序处理，提前量为零不排队',()=>{
  const {q,press,at}=setup(undefined,{bufferSeconds:0})
  q.enqueue(press('a',0,0));q.enqueue(press('b',1,0))
  assert.deepEqual(q.advance(0).map(kind),['started','tooEarly'])
  assert.equal(kind(at('third',1,.489)[0]),'tooEarly')
  assert.equal(kind(at('fourth',1,.49)[0]),'started')
})
test('预输入期间自动段已经换手，旧输入不能串到下一段',()=>{
  const p=work(shot('a'),strike('b'),shot('c'))
  p.graph={positions:{},edges:[{from:'a',to:'b',when:'finish',wait:0,passive:false}]}
  const {at,q}=setup(p,{bufferSeconds:.6})
  at('1',0,0)
  assert.equal(kind(at('2',2,.6)[0]),'buffered')
  assert.equal(kind(q.advance(1.11)[0]),'windowChanged')
  assert.equal(q.buffered,undefined)
})

test('保存、打开空白创作所得的槽位工程，重播输入和每次实际接触',()=>{
  const p=work(strike('a',.49,1.5),shot('b',2),strike('c'))
  const serialized=JSON.stringify(p,null,2)
  const reopened=projectSchema.parse(JSON.parse(serialized))
  const presses:Press[]=[
    [0,0],[1,.2],[1,.41],[2,.5],[0,1.16],[2,1.18],[1,1.66],[0,1.7]
  ].map(([slot,at],i)=>({id:'p'+i,slotId:p.slots![slot].id,at}))
  function replay(project:Project){
    const q=createInputQueue(project,engine)
    for(const press of presses)assert.equal(q.enqueue(press),'queued')
    return q.advance(3).map(e=>{
      if(e.kind!=='started')return e
      const {play,...receipt}=e
      return {...receipt,casts:play.sequence.casts.map(c=>({
        id:c.skill.id,start:play.start+c.start,targets:c.contacts.map(e=>e.target)
      }))}
    })
  }
  const decisions=replay(reopened)
  assert.deepEqual(decisions,replay(p))
  assert.deepEqual(decisions.map(e=>e.kind==='rejected'?e.reason:e.kind),
    ['started','tooEarly','buffered','started','tooEarly','cooldown','started','cooldown','started'])
  assert.deepEqual(reopened,p)
  if(process.env.INPUTQUEUE_EVIDENCE==='1'){
    const out=join(homedir(),'Documents','SkillStudioDev','loadout','inputqueue')
    mkdirSync(out,{recursive:true})
    writeFileSync(join(out,'input.skillproject'),serialized)
    writeFileSync(join(out,'trace.json'),JSON.stringify({presses,decisions},null,2))
  }
})
test('插入短招结束后，旧远程仍有余韵但不能重新占用角色',()=>{
  const {q,at,ids}=setup(work({...shot('long'),recovery:2},strike('short'),shot('next')))
  started(at('first',0,0)[0])
  assert.equal(started(at('second',1,.66)[0]).mode,'chain')
  assert.deepEqual(q.live().map(p=>p.foreground),[false,true])
  q.advance(2)
  assert.deepEqual(q.live().map(p=>p.entry),['long'])
  assert.equal(q.live()[0].foreground,false)
  assert.equal(q.window(ids[2])?.previous,undefined)
  assert.equal(started(at('third',2,2)[0]).mode,'start')
})
test('重开后换角色、换位与换绑，命中和落空跟着现场走且保留原分支',()=>{
  const p=work(strike('a'),shot('near'),shot('far'))
  p.graph={positions:{},edges:[
    {from:'a',to:'near',when:'contact',wait:0,passive:true},
    {from:'a',to:'far',when:'miss',wait:0,passive:true}
  ]}
  const nearRun=started(setup(p).at('first',0,0)[0]).play.sequence
  assert.deepEqual(nearRun.casts.map(c=>c.skill.id),['a','near'])
  assert.deepEqual(nearRun.casts[0].contacts.map(c=>c.target),[81])
  const next=bindSlot(projectSchema.parse(JSON.parse(JSON.stringify(p))),'a','basic',undefined,p.slots![1].id)
  const [caster,target]=next.actors
  next.actors=[{...caster,id:203,rig:target.rig,pos:pt(4,2)},{...target,id:303,rig:caster.rig,pos:pt(-2,2)}]
  next.aim=pt(-2,2)
  const {at,q,ids}=setup(next)
  const replay=started(at('second',1,0)[0]).play
  assert.equal(replay.slotId,p.slots![1].id)
  assert.deepEqual(replay.sequence.casts.map(c=>c.skill.id),['a','far'])
  assert.equal(replay.sequence.casts[0].contacts.some(c=>c.target===303),false)
  assert.equal(q.window(ids[2])?.open,.49)
  assert.deepEqual(next.graph,p.graph)
})
