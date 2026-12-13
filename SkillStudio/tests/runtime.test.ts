import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createRuntime} from '../sdk/runtime.js'
import {createSkill,actorAt,pt} from '../sdk/document.js'
import type {Entity,Skill} from '../sdk/model.js'

const runtime=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
const caster=actorAt(1,'caster',0,0,0)
const enemy=actorAt(7,'target',1,5,0)
const origin={x:0,y:enemy.height*.55,z:0}
const base:Skill={...createSkill(),count:1,interval:.25,path:'line',release:.5,range:10,speed:10,
  radius:.1,area:0,stacks:1,duration:1,effect:'freeze',lift:0,bend:0}
const run=(time:number,patch:Partial<Skill>={},extra:Entity[]=[enemy])=>
  runtime.sample({...base,...patch},[caster,...extra],time,origin,pt(5,0))
const near=(a:number,b:number,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b)

test('first release, sphere sweep, temporal tail and immutable seek',()=>{
  const {motion,...windup}=run(.49)
  assert.deepEqual(windup,{shots:[],tails:[],contacts:[],statuses:[]})
  assert.deepEqual(motion?.map(a=>a.pos),[caster.pos,enemy.pos])
  const before=run(.72)
  near(before.shots[0].pos.x,2.2)
  const hit=run(.95)
  assert.equal(hit.shots.length,0)
  near(hit.contacts[0].time,.95)
  near(hit.contacts[0].pos.x,4.5)
  assert.equal(hit.tails?.[0].progress,1)
  const tail=run(1.3).tails![0].trail
  near(tail[0].x,3)
  near(tail.at(-1)!.x,4.5)
  assert.equal(run(1.46).tails!.length,0)
  const tangent=run(.72,{trail:0}).shots[0].trail
  assert.equal(tangent.length,2)
  assert.ok(tangent[1].x>tangent[0].x)
  assert.equal(run(.95,{trail:0}).tails!.length,0)
  assert.deepEqual(run(.72),before)
  assert.deepEqual(run(30).contacts,hit.contacts)
})

test('laterally moving target dodges line, homing catches, high speed sweeps small shapes',()=>{
  const moving={...enemy,velocity:pt(0,3)}
  assert.equal(run(2,{},[moving]).contacts.length,0)
  assert.equal(run(2,{path:'home'},[moving]).contacts[0].target,7)
  const tiny={...enemy,radius:.01}
  const shot=run(.52,{speed:2000,radius:.01},[tiny]).contacts[0]
  near(shot.time,.5+4.98/2000)
})

test('cyclic ranking is deterministic and casters do not select themselves as allies',()=>{
  const far=actorAt(8,'far',1,8,1)
  const cluster=actorAt(9,'nearby',1,8,2)
  const friend=actorAt(3,'friend',0,2,1)
  const set=[enemy,far,cluster,friend]
  assert.deepEqual(run(.5,{count:4,interval:0},set).shots.map(s=>s.target),[7,8,9,7])
  assert.equal(run(.5,{sort:'farthest'},set).shots[0].target,9)
  assert.equal(run(.5,{sort:'cluster',area:1},set).shots[0].target,8)
  assert.equal(run(2,{target:'ally'},set).contacts[0].target,3)
  assert.equal(run(2,{target:'ally'},[enemy]).contacts.length,0)
  const tied=[{...enemy,id:12,pos:pt(-5,0)},enemy]
  assert.equal(run(.5,{},tied).shots[0].target,7)
  assert.equal(run(.5,{},tied.reverse()).shots[0].target,7)
})

test('world sockets override caster translation per emission without leaking into future samples',()=>{
  const set=[{...caster,velocity:pt(0,2)},enemy]
  const skill={...base,count:3}
  const sockets=[origin,{x:.5,y:1.65,z:.15}]
  const second=runtime.sample(skill,set,.75,origin,pt(5,0),sockets)
  assert.deepEqual(second.shots.find(s=>s.id===1)?.pos,sockets[1])
  const third=runtime.sample(skill,set,1,origin,pt(5,0),sockets)
  near(third.shots.find(s=>s.id===2)!.pos.z,1)
  const old=runtime.sample(skill,set,.75,origin,pt(5,0))
  near(old.shots.find(s=>s.id===1)!.pos.z,.5)
  assert.deepEqual(runtime.sample(skill,set,.75,origin,pt(5,0),[]),old)
  assert.throws(()=>runtime.sample(skill,set,.8,origin,pt(5,0),Array(33).fill(origin)))
})

test('ground expands once, excludes allies and records immune targets without a status',()=>{
  const set=[enemy,{...actorAt(8,'immune',1,6,0),immune:true},actorAt(9,'ally',0,5,0)]
  const f=run(1.5,{target:'ground',area:1},set)
  assert.deepEqual(f.contacts.map(c=>[c.target,c.immune]),[[-1,false],[7,false],[8,true]])
  assert.deepEqual(f.contacts.map(c=>c.secondary),[false,true,true])
  assert.deepEqual(f.statuses.map(s=>s.target),[7])
  assert.equal(run(1.5,{target:'ground',range:2},set).contacts[0].pos.x,2)
  assert.equal(run(1.5,{effect:'none'}).statuses.length,0)
})

test('stack threshold, shared expiry and gaps between casts',()=>{
  const s={count:3,stacks:2}
  assert.equal(run(1,s).statuses[0].active,false)
  assert.equal(run(1.21,s).statuses[0].active,true)
  const full=run(1.5,s).statuses[0]
  assert.equal(full.stacks,2)
  near(full.end,2.45)
  assert.equal(run(2.45,s).statuses.length,0)
  assert.equal(run(1.5,{...s,duration:.15}).statuses[0].active,false)
})

test('moving target stops at activation, subsequent shots seek its controlled location, no jump on expiry',()=>{
  const moving={...enemy,velocity:pt(0,2)}
  const s:Partial<Skill>={path:'home',count:3,stacks:2,interval:.35}
  const sample=(time:number)=>run(time,s,[moving])
  const hits=sample(5).contacts
  assert.equal(hits.length,3)
  const [first,second,third]=hits
  const during=sample(second.time+.12)
  const stopped=during.motion![1].pos.z
  near(sample(first.time+.05).motion![1].velocity.z,2)
  near(stopped,2*(second.time-base.release))
  near(during.statuses[0].start,second.time)
  near(during.motion![1].distance,2*second.time)
  near(sample(third.time+.2).motion![1].distance,during.motion![1].distance)
  near(sample(third.time+.2).motion![1].velocity.z,0)
  near(Math.hypot(third.pos.z-stopped,third.pos.x-5),.5,1e-6)
  const expiry=third.time+1
  near(sample(expiry).motion![1].pos.z,stopped)
  near(sample(expiry+.1).motion![1].pos.z,stopped+.2)
  near(sample(expiry+.1).motion![1].velocity.z,2)
  assert.deepEqual(sample(second.time+.12),during)
})

test('movement factors integrate only active windows and preserve immunity',()=>{
  const moving={...enemy,velocity:pt(0,1)}
  for(const [effect,factor] of Object.entries({slow:.5,root:0,freeze:0,haste:1.5,silence:1,none:1})){
    const s:Partial<Skill>={path:'home',effect:effect as Skill['effect']}
    const hit=run(3,s,[moving]).contacts[0]
    const halfway=run(hit.time+.5,s,[moving]).motion![1]
    near(halfway.velocity.z,factor)
    near(halfway.pos.z,hit.time-base.release+.5*factor)
    near(halfway.distance,hit.time+.5*factor)
    near(run(hit.time+1.5,s,[moving]).motion![1].distance,hit.time+factor+.5)
    const immune=run(hit.time+.5,s,[{...moving,immune:true}])
    assert.equal(immune.statuses.length,0)
    near(immune.motion![1].velocity.z,1)
  }
})

test('arc apex, secondary target on return, self orbit, duration and trail',()=>{
  const arc=run(.75,{path:'arc',bend:.8,lift:1.1}).shots[0]
  near(arc.pos.y,origin.y+1.1)
  near(arc.pos.z,-.8)
  const other={...actorAt(10,'late',1,2,3),velocity:pt(0,-3.75)}
  assert.deepEqual(run(2,{path:'return',sort:'farthest'},[enemy,other]).contacts.map(c=>c.target),[7,10])
  const s:Partial<Skill>={target:'self',path:'orbit',count:2,interval:0,duration:2}
  const orbit=run(1,s)
  assert.equal(orbit.contacts[0].target,caster.id)
  assert.equal(orbit.shots.length,2)
  assert.notDeepEqual(orbit.shots[0].pos,orbit.shots[1].pos)
  assert.equal(run(2.55,s).tails?.length,2)
  assert.equal(run(3.1,s).tails?.length,0)
})

test('capacity bounds, invalid ids and extreme legal number of concurrent contacts',()=>{
  assert.throws(()=>run(1,{count:33}))
  assert.throws(()=>run(1,{speed:NaN}))
  assert.throws(()=>run(1,{},[enemy,enemy]))
  const many=Array.from({length:63},(_,i)=>({...enemy,id:i+2}))
  const f=run(1.3,{target:'ground',area:3,count:32,interval:0},many)
  assert.equal(f.contacts.length,32*64)
  assert.equal(f.statuses.length,63)
  assert.throws(()=>run(1,{},[...many,enemy]))
})
