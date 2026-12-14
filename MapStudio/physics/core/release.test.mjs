import test from 'node:test'
import assert from 'node:assert/strict'
import {createTake} from '../index.mjs'
import {releaseSystem} from './release.mjs'
import {edited} from './studio/edit.mjs'
import {bake} from './studio/bake.mjs'

const id='r-13'
const mode='dynamic'
const identity=[0,0,0,1]
const shape={type:'box',size:[.08,.08,.08]}
const prop={id,shape,mass:.4,mode}
const floor={id:'base',shape:{type:'box',size:[6,.2,6]},position:[0,-.1,0],mode:'fixed',ground:true}
const command={type:'grasp.release',bodyId:id}
function take(){
  return {format:'cine/take@1',fps:24,interval:4,
    frames:Array.from({length:23},(_,i)=>({bodies:[{id,position:[.01*i,1.2,0],rotation:identity,shape}],
      events:[0,3].includes(i)?[command]:[]})),
    systems:{grasp:{},rigid:{releaseBody:id,bodies:[prop,floor],hz:240}}}
}
const grasp=()=>({
  step:f=>({channels:{grasp:{owners:f.tick===0?[{actorId:'carrier',bodyId:id}]:[]}}}),
  snapshot:()=>null,restore(){}
})

test('改变接近方向后可保留同一末姿的自由轨迹，末姿不同则拒绝',()=>{
  const input=take()
  delete input.systems.grasp
  input.systems.rigid.firstFree=4
  const changed=structuredClone(input)
  changed.systems.rigid.referenceRelease=[2,3].map(tick=>({tick,...input.frames[tick].bodies[0]}))
  changed.frames[2].bodies[0].position[0]-=.008
  const a=createTake(input),b=createTake(changed)
  try{
    assert.notDeepEqual(a.at(2).bodies,b.at(2).bodies)
    for(const tick of [3,4,15,19,0,4])assert.deepEqual(a.at(tick).bodies,b.at(tick).bodies)
  }finally{a.dispose();b.dispose()}
  changed.frames[3].bodies[0].position[1]+=.005
  const c=createTake(changed)
  try{assert.throws(()=>c.at(4),/末次持有/)}finally{c.dispose()}
  changed.systems.rigid.referenceRelease[1].tick--
  assert.throws(()=>createTake(changed),/连续两帧/)
})

test('release is gated by the last owner, inherits velocity, lands once and rewinds across activation',()=>{
  const current=take()
  const t=createTake(current,{grasp})
  try{
    const frames=current.frames.map((_,i)=>t.at(i))
    assert(!frames[0].events.some(e=>e.type==='scene.detached'))
    assert(!frames[2].channels.rigid)
    const start=frames[3].events.find(e=>e.type==='scene.detached')
    assert.equal(start.tick,3)
    assert(Math.abs(start.velocity[0]-.24)<1e-9)
    assert.equal(frames[3].bodies[0].position[1],1.2)
    assert(frames[4].bodies[0].position[1]<1.2)
    assert(frames[4].bodies[0].position[0]>.03)
    const hits=frames.flatMap(f=>f.events.filter(e=>e.type==='scene.landed'))
    assert.equal(hits.length,1)
    assert(hits[0].impulse>0)
    for(const i of [12,3,5,1,18,15,2,3,4,22])assert.deepEqual(t.at(i),frames[i])
    assert.equal(current.frames[22].bodies[0].position[1],1.2)
  }finally{t.dispose()}
})

test('off-centre body uses world centre of mass, equivalent quaternion signs do not add a spin',()=>{
  const shapeA={...shape,offset:[1,0,0],weight:2},shapeB={...shape,offset:[-1,0,0],weight:1}
  const config={releaseBody:id,bodies:[{...prop,shapes:[shapeA,shapeB]}]}
  const backend=()=>({step(){},restore(){},snapshot(){}})
  function launch(q){
    const r=releaseSystem(config,backend)
    const f={dt:.5,channels:{},bodies:[{id,position:[1,0,0],rotation:identity}],events:[]}
    r.step(f)
    const result=r.step({...f,tick:1,bodies:[{...f.bodies[0],rotation:q}],events:[command]}).events[0]
    r.dispose()
    return result
  }
  const s=Math.SQRT1_2
  const a=launch([0,s,0,s]),b=launch([0,-s,0,-s])
  assert(Math.abs(a.velocity[0]+2/3)<1e-10&&Math.abs(a.velocity[2]+2/3)<1e-10)
  assert(Math.abs(a.angularVelocity[1]-Math.PI)<1e-10)
  assert(Math.abs(b.angularVelocity[1]-a.angularVelocity[1])<1e-10)
})

test('a delayed world rejects a second free body and never infers a missing mass',()=>{
  const source=take()
  source.systems.rigid.bodies.push({...prop,id:'other'})
  assert.throws(()=>createTake(source),/单个/)
  source.systems.rigid.bodies=[{...prop,mass:null}]
  assert.throws(()=>createTake(source),/正质量/)
  delete source.systems.grasp
  assert.throws(()=>createTake(source),/握持/)
})

test('a lost planned support is reported per performer, with other performers still seated',()=>{
  const f={tick:0,channels:{actors:[{id:'other',contacts:[{kind:'seat',touching:true}]}]},
    bodies:[],actors:[],events:[]}
  const project={metadata:{seatPlan:[{id:'lead',start:0,end:0}]}}
  const cache=bake({length:1,at:()=>f,dispose(){}},undefined,project)
  assert(cache.frames[0].flags[5]&&cache.frames[0].flags[15])
})

test('coordinated placement rotates every leg with the performer and never moves an unrelated prop',()=>{
  const box=(id,position)=>({id,position,rotation:identity,shape,mode:'static'})
  const actor={id:'lead',joints:{Pelvis:[1,1,1]}}
  const support={...box('bench',[2,.5,1]),halfExtents:[.25,.05,.35],supports:['seat']}
  const bodies=[support,box('leg',[2,.25,1.2]),box('tree',[-2,.25,1])]
  const source={format:'cine/take@1',fps:24,frames:[{actors:[actor]}],bodies,metadata:{
    controls:[{id:'bench',legs:['leg']}]},systems:{actors:{tracks:{lead:{
      contacts:[{kind:'seat',start:0,end:0,body:'bench'}]}},surfaces:[support]}}}
  const next=edited(source,{id:'lead',action:'linked',value:[1,0,.5],yaw:Math.PI/2})
  const [seat,leg,tree]=next.bodies
  assert(Math.abs(seat.position[0]-2)<1e-10&&Math.abs(seat.position[2]-.5)<1e-10)
  assert(Math.abs(leg.position[0]-2.2)<1e-10&&Math.abs(leg.position[2]-.5)<1e-10)
  assert.deepEqual(tree,source.bodies[2])
  assert.deepEqual(source.bodies[0].position,[2,.5,1])
  assert.throws(()=>edited(source,{id:'lead',action:'linked',value:[0,.25,0]}),/落地/)
})
