import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createField} from './index.mjs'

const dt=1/60
const main={id:'traveller',x:0,y:0,z:0}
const stream={surface:()=>({height:0,material:'soil'}),waterAt:x=>x<1?{y:.21,flow:[.8,0]}:null}
const max=a=>a.reduce((peak,x)=>Math.max(peak,Math.abs(x)),0)

test('ankles enter water, splash, lose speed and leave damp footprints ashore',()=>{
  const f=createField(stream)
  const inWater=f.step(dt,{actors:[{...main,vx:2}]})
  assert.ok(inWater.particles.length>0)
  assert.ok(inWater.feedback[0].submerged>0)
  assert.ok(inWater.feedback[0].impulse[0]<0)
  assert.ok(max(f.grid().height)>0)
  for(let i=1;i<=56;i++)f.step(dt,{actors:[{...main,x:i*.04}]})
  assert.ok(f.grid().marks.some(m=>m.wetness>.6))
  const mark=f.grid().marks.at(-1)
  assert.ok(f.sample(mark.x,mark.y,mark.z).wetness>.4)
  for(let i=0;i<200;i++)f.step(dt)
  assert.equal(max(f.grid().height),0)
  assert.equal(f.grid().particles.length,0)
})

test('an elevated bridge blocks water interaction while a shallow landing sends waves out',()=>{
  const bridge=createField({...stream,surface:()=>2})
  const result=bridge.step(dt,{actors:[{...main,y:2}]})
  assert.equal(result.feedback[0].submerged,0)
  assert.equal(result.particles.length,0)
  const f=createField(stream)
  f.step(dt,{hits:[{...main,y:1.2}]})
  assert.ok(f.grid().particles.length)
  for(let i=0;i<18;i++)f.step(dt)
  assert.ok(Math.abs(f.sample(.56,0,0).wave)>.0001)
})

test('buoyancy equals displaced water weight and relative drag follows the current',()=>{
  const f=createField(stream),body={...main,y:.1,radius:.1,mass:3}
  const a=f.forceAt(body,dt)
  assert.ok(Math.abs(a.y-1000*9.81*4*Math.PI*.001/3)<1e-6)
  assert.ok(a.x>0)
  assert.equal(f.forceAt({...body,vx:.8},dt).x,0)
  const fast=f.forceAt({...body,vx:12},dt)
  assert.ok(fast.x<0&&12+fast.x*dt/body.mass>.8)
  assert.equal(f.forceAt({...body,x:3},dt).y,0)
})

test('moving field follows whole cells, retains contacts, springs recover after exit',()=>{
  const f=createField()
  for(let i=0;i<18;i++)f.step(dt,{actors:[main]})
  const bend=()=>Math.hypot(...f.sample(.14,0,0).bend)
  assert.ok(bend()>.25)
  f.step(dt,{focus:{x:3,z:0}})
  assert.ok(bend()>.23)
  for(let i=0;i<140;i++)f.step(dt)
  assert.ok(bend()<.001)
  f.step(dt,{actors:[{...main,x:1000}]})
  assert.equal(bend(),0)
})

test('rain, temperature and the spatial wind sampler change the feedback',()=>{
  const f=createField({windAt:x=>({x:x>0?3:-3,z:0,y:0})})
  assert.ok(f.forceAt({...main,x:2},dt).x>0)
  assert.ok(f.forceAt(main,dt).x<0)
  for(let i=0;i<90;i++)f.step(dt,{weather:{rain:1,temperature:8}})
  const wet=f.sample(0,0,0).wetness
  assert.ok(wet>.4)
  f.setWeather({rain:0,temperature:41})
  for(let i=0;i<90;i++)f.step(dt)
  assert.ok(f.sample(0,0,0).wetness<wet)
})

test('JSON state reproduces next frame, including particles. Reject incompatible state',()=>{
  const f=createField({...stream,size:33})
  f.step(dt,{actors:[main],hits:[{...main,x:.3}]})
  const saved=JSON.parse(JSON.stringify(f.save()))
  const expected=f.step(dt,{actors:[{...main,x:.05}]})
  const replay=createField({...stream,size:33})
  replay.restore(saved)
  assert.deepEqual(replay.step(dt,{actors:[{...main,x:.05}]}),expected)
  assert.deepEqual(replay.save(),f.save())
  assert.throws(()=>replay.restore({...saved,size:17}))
  replay.reset()
  assert.equal(max(replay.grid().height),0)
  assert.equal(replay.grid().particles.length,0)
})

test('bounded memory and work per step with over-budget input',t=>{
  assert.throws(()=>createField({size:194}))
  const f=createField({...stream,limits:{particles:32}})
  const input=Array.from({length:300},(_,id)=>({...main,id,x:(id%9)*.33,z:Math.floor(id/9)*.35,y:.1}))
  const times=[]
  for(let i=0;i<120;i++){
    const start=performance.now()
    const output=f.step(dt,{actors:input,props:input,hits:input})
    times.push(performance.now()-start)
    assert.equal(output.dropped,900-12-48-16)
    assert.equal(output.feedback.length,60)
    assert.ok(output.particles.length<=32)
    assert.ok(output.marks.length<=144)
  }
  times.sort((a,b)=>a-b)
  t.diagnostic('120 steps, 97×97, 12 actors, 48 props, 16 impacts. Median '+times[60].toFixed(2)+' ms, p95 '+times[114].toFixed(2)+' ms')
  assert.equal(f.save().contacts.length,60)
  assert.ok(f.grid().height.every(Number.isFinite))
  assert.throws(()=>f.step(.3))
})
