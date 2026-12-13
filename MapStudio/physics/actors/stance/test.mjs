import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createStance} from './index.mjs'

function hold(filter,frame,count=48,h=1/60){
  let pose
  for(let i=0;i<count;i++)pose=filter.step(h,frame)
  return pose
}
const near=(a,b,tol=.001)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)
const support={height:4,clearance:0,normal:{x:-.32,y:1,z:0}}
const swing={height:4,clearance:.12,normal:{x:-.32,y:1,z:0}}

test('feet follow separate support planes, not a lower storey or a swinging sole',()=>{
  const f=createStance()
  const p=hold(f,{y:4,feet:[{...support,height:4.063},{...support,height:3.948}]})
  near(p.feet[0].offset,.063);near(p.feet[1].offset,-.052)
  near(p.pelvis,-.052*.94)
  assert.ok(p.roll<0)
  const n=p.feet[0].normal
  near(Math.hypot(n.x,n.y,n.z),1)
  const q=hold(f,{y:4,feet:[swing,{...support,height:0}]})
  near(q.feet[0].normal.y,1);near(q.feet[1].offset,0)
  near(q.feet[0].weight,0);near(q.feet[1].weight,1)
})

test('accelerate, brake, settle and reset without residual lean',()=>{
  const f=createStance()
  hold(f,{})
  assert.ok(hold(f,{vz:5},5).pitch>.15)
  assert.ok(hold(f,{vz:5}).pitch>.1)
  const brake=hold(f,{},6)
  assert.ok(brake.pitch<-.04&&brake.pelvis<-.01&&brake.spread>.05)
  near(hold(f,{},120).pitch,0)
  f.reset()
  assert.deepEqual(f.step(.01,{}),createStance().step(.01,{}))
})

test('jump, fall, asymmetric tuck, landing and actor-scoped impacts',()=>{
  const f=createStance()
  const up=hold(f,{grounded:false,vy:4},12)
  assert.ok(up.feet[0].offset>up.feet[1].offset&&up.feet[0].back>.1)
  const down=hold(f,{grounded:false,vy:-5},12)
  assert.ok(down.spread>up.spread&&down.feet[0].offset<up.feet[0].offset)
  const land=hold(f,{grounded:true},3)
  assert.ok(land.impact>.65&&land.pelvis<-.04)
  const other={id:'npc',events:[{id:'player',type:'land',speed:6}]}
  near(hold(f,other,100).impact,0)
  assert.ok(f.step(.02,{...other,id:'player'}).impact===1)
})

test('deep water, snow and mud lift the swing, compress only soft ground',()=>{
  const run=(extra)=>hold(createStance(),{y:4,vz:2,feet:[{...swing,...extra},{...support,...extra}]})
  const shallow=run({water:4.05}),deep=run({water:4.63})
  assert.ok(shallow.feet[0].offset<deep.feet[0].offset)
  near(deep.feet[1].offset,0)
  for(const material of ['snow','mud']){
    const thin=run({material,[material+'Depth']:.03}),thick=run({material,[material+'Depth']:.2})
    assert.ok(thin.feet[1].offset>thick.feet[1].offset)
    assert.ok(thin.feet[0].offset<thick.feet[0].offset)
  }
  const swim=hold(createStance(),{swimming:true,grounded:false})
  assert.ok(swim.feet[0].back>.08&&swim.pitch>.24)
  near(swim.feet[1].weight,0)
})

test('local headwind, crosswind, skill attenuation, frame-rate independence',()=>{
  const input={wind:{x:9,z:-10}}
  const q=hold(createStance(),input,15,1/30)
  const p=hold(createStance(),input,60,1/120)
  near(q.pitch,p.pitch,.000001);near(q.roll,p.roll,.000001)
  assert.ok(q.pitch>.12&&q.roll>.1)
  const turn=hold(createStance(),{...input,yaw:Math.PI})
  assert.ok(turn.pitch<0&&turn.roll<0)
  const attack=hold(createStance(),{...input,action:'cast'})
  assert.ok(attack.pitch<q.pitch*.2&&attack.spread<q.spread*.2)
  assert.throws(()=>createStance().step(NaN,{}))
})
