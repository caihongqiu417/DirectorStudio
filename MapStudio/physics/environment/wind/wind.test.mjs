import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createWind} from './index.mjs'

const wall={center:[0,0],half:[.22,2],yaw:0,round:false,low:0,high:3}
const norm=p=>Math.hypot(p.x,p.y,p.z)
const delta=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
test('seeded gusts vary continuously in space and time and queries ignore render order',()=>{
  const a=createWind({seed:13}),b=createWind({seed:13}),c=createWind({seed:14})
  const first=a.sample(1,1,1)
  assert.ok(delta(first,c.sample(1,1,1))>.01)
  for(let i=0;i<80;i++){
    a.step(1/60)
    a.sample(i*.13,2,-i*.21)
    b.step(1/60)
    const p=a.sample(i/8,1,0)
    assert.deepEqual(p,b.sample(i/8,1,0))
    assert.ok(delta(p,a.sample(i/8+.00001,1,0))<.0002)
  }
  assert.ok(delta(first,a.sample(1,1,1))>.05)
  a.reset()
  assert.deepEqual(first,a.sample(1,1,1))
})
test('lee side changes on reversal, altitude, wall heading and removal',()=>{
  const field=createWind({wind:[5,0],gust:0,obstacles:[wall]})
  const forward=field.sample(-1,1,0)
  assert.ok(norm(field.sample(1,1,0))<.25*norm(forward))
  assert.ok(norm(field.sample(14,1,0))>.98*norm(forward))
  assert.ok(norm(field.sample(1,6,0))>norm(forward))
  field.step(.1,{wind:[-5,0]})
  assert.ok(norm(field.sample(-1,1,0))<.25*norm(field.sample(1,1,0)))
  assert.equal(field.floor(0,1,true),3)
  field.invalidate([{...wall,yaw:90}])
  assert.equal(field.floor(0,1,true),0)
  assert.equal(field.floor(1,0,true),3)
  field.invalidate([])
  assert.equal(field.sample(-1,1,0).x,-forward.x)
})
test('terrain redirects uphill and downhill flow, water level and edited heights invalidate',()=>{
  let slope=.5
  const a=createWind({wind:[4,0],gust:0,surface:(x,z)=>({height:x*slope})})
  assert.ok(a.sample(0,.1,0).y>.5)
  assert.ok(a.sample(0,15,0).y<.05)
  slope=-.5
  a.invalidate()
  assert.ok(a.sample(0,.1,0).y<-.5)
  assert.equal(createWind({surface:()=>({height:-2,water:{y:.5}})}).floor(1,2),.5)
})
test('a moving actor stirs local air; the wake survives a JSON round trip and dissipates',()=>{
  const w=createWind({wind:[0,0],seed:'gust'})
  for(let i=0;i<=30;i++)w.step(1/60,{actors:[{id:'a',x:i/30,y:0,z:0}]})
  const wake=w.sample(.88,.2,.2)
  assert.ok(wake.x>0&&wake.y>0&&wake.z>0&&wake.stir>0)
  assert.equal(norm(w.sample(20,.2,0)),0)
  const save=JSON.parse(JSON.stringify(w.snapshot()))
  w.step(2)
  assert.equal(norm(w.sample(.88,.2,.2)),0)
  w.restore(save)
  assert.deepEqual(w.sample(.88,.2,.2),wake)
  assert.throws(()=>w.restore({...save,seed:'other'}))
  const copy=createWind({seed:'gust'})
  copy.restore(save)
  const input={actors:[{id:'a',x:1.22,y:0,z:.1}],wind:[.8,-.5]}
  assert.deepEqual(copy.step(.1,input),w.step(.1,input))
  assert.deepEqual(copy.sample(1,.25,.1),w.sample(1,.25,.1))
})
test('compiled maps use paired XZ coordinates and a live viewport uses scalar coordinates',()=>{
  const ground={
    height:([x,z])=>x+z,waterAt:([x,z])=>x>z?6:null,walkSpace(){}
  }
  const compiled=createWind({surface:{ground,obstacles:[wall]}})
  const plain=createWind({surface:ground})
  const live=createWind({surface:{ground:(x,z)=>x+z,waterAt:(x,z)=>x>z?6:null}})
  assert.equal(compiled.floor(0,0,true),3)
  for(const wind of [compiled,plain,live]){
    assert.equal(wind.floor(1.6,0),6)
    assert.equal(wind.floor(0,.8),.8)
    assert.equal(wind.waterCover(1.6,0),1)
    assert.equal(wind.waterCover(0,.8),0)
  }
})

test('bad clocks and malformed queries do not enter the field',()=>{
  const f=createWind()
  assert.throws(()=>f.step(-1))
  assert.throws(()=>f.sample(Number.NaN,0,0))
  assert.throws(()=>f.step(.01,{wind:[0,Infinity]}))
  assert.equal(f.time,0)
})
