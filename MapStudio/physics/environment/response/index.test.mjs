import {test} from 'node:test'
import assert from 'node:assert/strict'
import {contactMaterial,createResponses,interactionSettings} from './index.mjs'
import {createWind} from '../wind/index.mjs'

const site=(material,extra={})=>({material,height:2,friction:.82,...extra})
const rule=(extra={})=>({when:'hit',on:'any',effect:'snow',radius:2,strength:1,duration:1,skillId:'',...extra})
const event=(type,extra={})=>({type,x:0,z:0,...extra})
const act=(engine,...events)=>engine.step(0,{events})
const single=(material,config={})=>createResponses({surface:()=>site(material),config})
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' ≠ '+b)

test('settings preserve spawn, posture switch and bounded rules without mutating the source',()=>{
  const raw={
    spawn:{x:1.25,z:-2,yaw:.52,worldId:'world-1'},procedural:false,
    weather:'fog',angle:360,speed:20,volume:0,surface:'ice',
    rules:[rule({radius:.3,duration:.25,strength:.1}),rule({radius:12,duration:30,strength:3})]
  }
  const engine=single('meadow',raw)
  const original=structuredClone(raw)
  assert.equal(interactionSettings().procedural,true)
  assert.deepEqual(engine.config,original)
  raw.rules[0].radius=12
  const copy=engine.config
  copy.spawn.x=100
  copy.rules.length=0
  assert.deepEqual(engine.config,original)
  const many=Array.from({length:12},()=>rule())
  assert.equal(interactionSettings({rules:many}).rules.length,12)
  for(const value of [null,[],{rules:null},{rules:[...many,rule()]},{volume:1.01},{angle:-1},
    {procedural:1},{speed:NaN},{speed:21},{weather:'hail'},{surface:'lava'},
    {spawn:{x:0,z:0,yaw:Infinity}},{spawn:{x:0,z:0,yaw:0,worldId:5}}]){
    assert.throws(()=>interactionSettings(value))
  }
  for(const fields of [{radius:.299},{radius:12.1},{duration:.24},{duration:30.1},{strength:0},
    {strength:3.01},{skillId:'x'.repeat(257)},{when:'noop'},{effect:'other'},{on:'lava'}]){
    assert.throws(()=>interactionSettings({rules:[rule(fields)]}))
  }
  assert.throws(()=>createResponses())
  for(const dt of [-.1,1.001,NaN])assert.throws(()=>engine.step(dt))
  assert.throws(()=>engine.configure({speed:Infinity}))
  assert.deepEqual(engine.config,original)
})

test('map materials, weather cover, flooding and surface overrides affect actual contact',()=>{
  for(const [raw,name] of [['forest','grass'],['moss','grass'],['dirt','soil'],['clay','mud'],
    ['plank','wood'],['brick','stone'],['constructor','stone'],['__proto__','stone'],['toString','stone']]){
    assert.equal(contactMaterial(raw),name)
  }
  const map=(x,z,y)=>site(x<0?'meadow':'dirt',{ceiling:y,water:z>0?2.8:null})
  const engine=createResponses({surface:map})
  const grass=engine.surface(-1,0)
  assert.equal(grass.rawMaterial,'meadow')
  assert.equal(grass.kind,'grass')
  assert.ok(grass.vegetation>0)
  engine.configure({weather:'rain'})
  const mud=engine.surface(1,0)
  assert.equal(mud.material,'mud')
  assert.equal(mud.wetness,1)
  assert.ok(mud.friction<grass.friction)
  assert.equal(engine.weather.dust,0)
  engine.configure({weather:'snow'})
  assert.equal(engine.surface(1,0).material,'snow')
  assert.equal(engine.surface(1,0,5).material,'soil')
  assert.ok(engine.weather.temperature<0)
  assert.equal(engine.surface(1,1).material,'water')
  engine.configure({weather:'snow',surface:'sand'})
  assert.equal(engine.surface(1,0).material,'sand')
  assert.equal(engine.surface(1,1).material,'water')
  engine.configure({surface:'ice'})
  assert.equal(engine.surface(1,1).water,null)
  assert.equal(engine.surface(1,1).height,2.8)
})

test('event, material and skill filters select simultaneous rules and suppress the default only on a match',()=>{
  const engine=createResponses({
    surface:x=>site(x<0?'grass':'sand'),
    config:{rules:[
      rule({when:'cast',on:'grass',skillId:'b',effect:'leaves'}),
      rule({on:'grass',skillId:'a',effect:'dust'}),
      rule({on:'grass',skillId:'b',effect:'wave'}),
      rule({on:'grass',effect:'gust'})
    ]}
  })
  const emit=(type,skillId,x=-1)=>act(engine,event(type,{skillId,x})).created.map(q=>q.effect)
  assert.deepEqual(emit('cast','b'),['leaves'])
  assert.deepEqual(emit('cast','a'),['gust'])
  assert.deepEqual(emit('hit','b'),['wave','gust'])
  assert.deepEqual(emit('hit','a'),['dust','gust'])
  assert.deepEqual(emit('hit','other'),['gust'])
  assert.deepEqual(emit('hit','b',1),['dust'])
  assert.deepEqual(emit('step','a'),[])
})

test('actor strides emit steps and sprints only on the ground, with one entry per material transition',()=>{
  const engine=createResponses({
    surface:x=>site(x>1?'stone':'grass'),
    config:{rules:['step','sprint','enter'].map(when=>rule({when,effect:'leaves'}))}
  })
  const walk=(x,vx,grounded=true,id='one')=>engine.step(1/60,{
    actors:[{id,x,y:2,z:0,vx,grounded}]
  }).created.map(q=>q.event)
  assert.deepEqual(walk(0,0),['enter'])
  assert.deepEqual(walk(0,0,true,'two'),['enter'])
  assert.deepEqual(walk(.4,2),[])
  assert.deepEqual(walk(.8,2),['step'])
  assert.deepEqual(walk(1.2,4),['enter'])
  assert.deepEqual(walk(1.6,4),['step','sprint'])
  assert.deepEqual(walk(2.2,4,false),[])
  assert.deepEqual(walk(2.8,4,false),[])
  engine.reset()
  assert.equal(engine.zones.length,0)
  assert.deepEqual(walk(2.8,0),['enter'])
  assert.equal(engine.zones[0].id,1)
})

test('overlapping water freeze and melt zones respect radius, surface height and separate expiry times',()=>{
  const engine=createResponses({
    surface:()=>site('soil',{water:2.75}),
    config:{rules:[rule({on:'water'}),rule({on:'ice',effect:'melt',duration:.25,radius:.5})]}
  })
  const strike=event('hit',{x:3,z:-2})
  const first=act(engine,strike)
  assert.deepEqual(first.hits,[{id:'env-1',x:3,y:2.75,z:-2,radius:2,strength:1,effect:'snow'}])
  const at=(x,z)=>engine.surface(x,z)
  const frozen=at(3,-2)
  assert.equal(frozen.material,'ice')
  assert.equal(frozen.height,2.75)
  assert.equal(frozen.water,null)
  assert.ok(frozen.friction<.1)
  assert.equal(at(5,-2).material,'ice')
  assert.equal(at(4.5,-.5).material,'water')
  assert.equal(act(engine,strike).created[0].effect,'melt')
  assert.equal(at(3,-2).material,'water')
  assert.equal(at(4,-2).material,'ice')
  engine.step(.25)
  assert.deepEqual(at(3,-2),frozen)
  engine.step(.75)
  assert.equal(engine.zones.length,0)
  assert.equal(at(3,-2).height,2)
  assert.equal(at(3,-2).water,2.75)
})

test('wet, dry and melt change friction and moisture locally, then restore the original material',()=>{
  for(const [base,effect,material,wetness] of [
    ['soil','wet','mud',1],['sand','wet','mud',1],['mud','dry','soil',0],
    ['ice','melt','mud',1],['snow','melt','mud',1]
  ]){
    const engine=single(base,{rules:[rule({effect})]})
    const before=engine.surface(0,0)
    act(engine,event('hit'))
    const changed=engine.surface(0,0)
    assert.equal(changed.material,material)
    assert.equal(changed.wetness,wetness)
    assert.notEqual(before.friction,changed.friction)
    assert.deepEqual(engine.surface(0,2.01),before)
    engine.step(1)
    assert.deepEqual(engine.surface(0,0),before)
  }
})

test('gust direction, distance falloff and decay are additive over the shared wind field',()=>{
  const engine=single('stone',{weather:'wind',speed:4,angle:90,rules:[rule({effect:'gust',strength:2})]})
  const [vx,vz]=engine.weather.wind
  assert.ok(vx>4)
  close(vz,0)
  const field=createWind({wind:engine.weather.wind,seed:19})
  field.step(1/60,{actors:[{id:'walker',x:0,y:0,z:0,vx:2}]})
  const base=(x,z)=>field.sample(x,.4,z)
  const sample=(x,z)=>engine.windAt(x,.4,z,base(x,z))
  const gain=(x,z)=>sample(x,z).y-base(x,z).y
  act(engine,event('hit'))
  close(gain(0,0),6)
  close(gain(1,0),3)
  assert.ok(base(0,0).stir>0)
  assert.equal(sample(0,0).stir,base(0,0).stir)
  assert.ok(sample(-1,0).x<base(-1,0).x)
  assert.ok(sample(1,0).x>base(1,0).x)
  assert.ok(sample(0,-1).z<base(0,-1).z)
  assert.deepEqual(sample(2,0),base(2,0))
  assert.deepEqual(sample(3,0),base(3,0))
  engine.step(.5)
  close(gain(0,0),3)
  engine.step(.5)
  assert.deepEqual(sample(0,0),base(0,0))
  act(engine,event('hit'))
  engine.configure({speed:2,angle:180})
  assert.equal(engine.zones.length,0)
  close(engine.weather.wind[0],0)
  close(engine.weather.wind[1],-2)
})

test('default land and hit use local material; cast stirs air with no matching rule',()=>{
  for(const [base,effect] of [['meadow','leaves'],['clay','wet'],['sand','dust'],['dirt','dust'],
    ['wood','gust'],['stone','gust'],['ice','gust'],['snow','gust'],['water','wave']]){
    const engine=single(base)
    const {created,hits}=act(engine,event('hit',{power:100,radius:100}),event('land'),event('cast'))
    assert.deepEqual(hits.map(h=>h.effect),[effect,effect,'gust'])
    assert.equal(hits[0].strength,2)
    assert.equal(hits[0].radius,4)
    assert.ok(created[1].duration<created[0].duration)
    assert.equal(new Set(hits.map(h=>h.id)).size,3)
    assert.equal(act(engine,event('enter'),event('step'),event('sprint')).created.length,0)
  }
})

test('a burst of events is bounded and non-finite positions are ignored',()=>{
  const engine=single('stone')
  const queue=Array.from({length:70},(_,x)=>event('hit',{x}))
  const {zones}=act(engine,...queue,event('cast',{x:NaN}),event('hit',{z:Infinity}))
  assert.equal(zones.length,64)
  assert.equal(zones[0].x,6)
  assert.equal(zones.at(-1).x,69)
})
