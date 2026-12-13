import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createLocomotion} from './index.mjs'

const near=(a,b,tolerance=.001)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b)
const make=(sample=()=>({}),options={})=>createLocomotion({
  surface:(x,z,y)=>({height:0,...sample(x,z,y)}),...options
})
function run(motor,input,frames=60){
  const events=[]
  for(let i=0;i<frames;i++)events.push(...motor.step(1/60,input).events)
  return events
}

test('jump, in-air warp, external acceleration, landing and held key',()=>{
  const m=make()
  const jump=m.step(.1,{jump:true,force:{x:210}})
  assert.ok(!jump.grounded&&jump.velocity.x>0)
  assert.equal(jump.events[0].type,'jump')
  const warped=m.warp({x:4,y:0,z:5})
  near(warped.y,jump.y)
  assert.deepEqual(warped.velocity,jump.velocity)
  const events=run(m,{jump:true})
  assert.equal(events.filter(e=>e.type==='land').length,1)
  assert.ok(m.state.grounded&&m.state.x>4)
  assert.ok(m.step(1/60,{impulse:{z:4,y:2}}).velocity.z>3)
})
test('stable normals, narrow ledge rejection, step-up and large drop',()=>{
  const step=make(x=>({height:x<1?0:x<2?.32:-2}))
  const events=run(step,{x:1})
  assert.ok(events.some(e=>e.type==='step')&&events.some(e=>e.type==='ledge'))
  near(step.state.y,.32)
  assert.ok(step.state.x<2)
  assert.ok(run(step,{x:1,allowFall:true}).some(e=>e.type==='land'))
  near(step.state.y,-2)
  const lip=make(x=>({height:x>=1&&x<1.12?.25:0}))
  run(lip,{x:1})
  assert.ok(lip.state.x<1)
  for(const grade of [.25,2]){
    const ramp=make(x=>({normal:{x:-grade,y:1,z:0},height:grade*x}))
    run(ramp,{x:1})
    const {x,normal}=ramp.state
    near(Math.hypot(normal.x,normal.y,normal.z),1)
    assert.ok(grade===2?x===0:x>2)
  }
})
test('wading, swimming, current and return to dry terrain',()=>{
  const m=make(x=>({water:x<1?.2:x<3?2:null,flow:{x:0,z:1}}))
  const events=run(m,{x:1},150).map(e=>e.type)
  assert.ok(events.includes('splash')&&events.includes('swim')&&events.includes('dry'))
  assert.ok(m.state.grounded&&!m.state.swimming&&m.state.z>.5)
})
test('slippery surfaces coast farther and normal response is rate independent',()=>{
  function distance(material,fps){
    const m=make(()=>({material}))
    m.reset({velocity:{x:5}})
    for(let i=0;i<fps;i++)m.step(1/fps,{})
    return m.state.x
  }
  assert.ok(distance('ice',60)>distance('stone',60)*3)
  near(distance('ice',30),distance('ice',120))
})
test('platform carry and inherited launch velocity',()=>{
  const m=make(),platform={id:'deck',half:{x:2,z:2},position:{x:0,y:.25,z:0}}
  m.step(1/60,{platform})
  platform.position={x:.1,y:.3,z:0}
  const p=m.step(.1,{platform})
  assert.equal(p.platformId,'deck');near(p.x,.1);near(p.y,.3)
  platform.position.x=.2
  const jump=m.step(.1,{platform,jump:true})
  assert.ok(!jump.grounded&&jump.velocity.x>.7&&jump.y>.3)
})
test('contact produces one push per body per call and does not mutate host state',()=>{
  const box=Object.freeze({id:'box',x:.8,z:0,y:.3,radius:.3,mass:3})
  const m=make()
  const result=m.step(.3,{x:1,bodies:[box]})
  assert.ok(result.x<=.221)
  assert.equal(result.events.filter(e=>e.type==='push').length,1)
  assert.ok(result.events[0].impulse.x>0)
})
