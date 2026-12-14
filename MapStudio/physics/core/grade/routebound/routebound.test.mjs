import {test} from 'node:test'
import assert from 'node:assert/strict'
import {routebound,signature} from './index.mjs'
import {clock} from './clock.mjs'
import {rehearsal,supportRadius,shells} from './limbs.mjs'

const series=stamps=>({fps:24,frames:Array.from({length:51},(_,i)=>({contacts:stamps[i]?[{impulse:stamps[i]}]:[]}))})

test('受力窗口随接触换位，合并相邻峰值，源动作没有停格和跳段',()=>{
  const raw=series({8:5,10:4,14:.1,35:5})
  const {phase,ranges}=clock(raw,raw,{first:3,stretch:2})
  assert.deepEqual(ranges,[{start:5,end:12,stretch:3},{start:32,end:37,stretch:2}])
  assert.equal(phase[0],0)
  assert.equal(phase.at(-1),50)
  assert(phase.every((v,i)=>!i||v>phase[i-1]&&v-phase[i-1]<=1.0000001))
  assert.equal(clock(raw,series({12:1})).ranges[0].start,9)
  assert.equal(clock(raw,series({})),undefined)
  assert.throws(()=>clock(raw,raw,{first:Infinity}))
  assert.throws(()=>clock(raw,raw,{threshold:0}))
})

test('签名前置与横移预算，未触碰保留原件',async()=>{
  const id='换名',boxId='另一个箱子'
  const source={fps:24,metadata:{grade:{id}},systems:{rigid:{proxies:[]}},
    frames:series({}).frames.map(()=>({actors:[{id}]}))}
  const token=await signature(source),raw={...series({}),source:token,id,boxId}
  const req={id,boxId,signature:token,proof:await signature(raw)}
  const before=structuredClone(source)
  assert.equal((await routebound(source,raw,req)).project,undefined)
  for(const shiftMM of [60.1,-61,NaN])await assert.rejects(routebound(source,raw,{...req,shiftMM}),/横移/)
  await assert.rejects(routebound(source,raw,{...req,proof:'old'}),/摘要/)
  assert.deepEqual(before,source)
})

test('轮廓按米制，切球不越过截面，分段不增加整腿预算',()=>{
  const profile=[[-.03,.05],[.03,.07],[.37,.07],[.43,.05]]
  assert(Math.abs(supportRadius(.2,profile)-.07)<1e-9)
  assert(shells(.4,profile).every(v=>v.radius>0&&v.radius<=.07))
  assert.throws(()=>shells(.4,profile,0))
  const actor='演员',joints={},proxies=[]
  for(const side of ['Left','Right']){
    for(const [i,key] of ['Thigh','Shin','Foot'].entries())joints[side+key]=[0,.41*i,0]
    proxies.push({actor,id:side,joint:side+'Shin',end:side+'Foot',shapes:[{type:'capsule'}]})
  }
  const source={systems:{rigid:{proxies}},frames:[{actors:[{id:actor,joints}]}]}
  for(const knee of [true,false]){
    const rig=rehearsal(source,actor,{share:.6,knee})
    assert.equal(proxies.length,2)
    assert.equal(rig.proxies.length,4)
    for(const [key,v] of [['mass',3],['maxForce',600],['maxTorque',40]])
      assert(Math.abs(rig.proxies.reduce((total,p)=>total+p[key],0)-v)<1e-9)
  }
})
