import assert from 'node:assert/strict'
import test from 'node:test'
import {clock,schedule,sustain,signature,followThrough,pressTiming} from './index.mjs'
import {remap} from './phase.mjs'
import {dist} from '../../../actors/math.mjs'

const measured={contacts:[
  {side:'Left',part:'Shin',tick:70,impulse:1},
  {side:'Left',part:'Foot',tick:72,impulse:.8}]}
const source={fps:24,frames:Array(124)}

test('单调通过源起止帧，保持两端原速并缓慢回到正常步态',()=>{
  for(const [settings,length] of [[{},143],[pressTiming,147]]){
    const phase=schedule(source,measured,settings)
    assert.equal(phase.length,length)
    assert.equal(phase[0],0)
    assert.equal(phase.at(-1),123)
    const steps=phase.slice(1).map((p,i)=>p-phase[i])
    assert.ok(steps.every(x=>x>0&&x<1.003))
    assert.ok(steps[74]<.24&&steps[99]>.9)
  }
  const quick=schedule(source,measured,{extend:false})
  assert.equal(quick.length,124)
  assert.ok(quick.some((x,i)=>i&&x-quick[i-1]>1.8))
  assert.throws(()=>clock(8,6),/起势/)
})

test('换侧、缺少鞋掌接力或没有推力时不会套用同一受阻段',()=>{
  assert.equal(schedule(source,{contacts:[]}),undefined)
  assert.equal(schedule(source,{contacts:[measured.contacts[0],{...measured.contacts[1],side:'Right'}]}),undefined)
  const right=schedule(source,{contacts:measured.contacts.map(c=>({...c,tick:c.tick-8,side:'Right'}))})
  assert.equal(right.findIndex((v,i)=>v!==i),62)
})

test('有手排事件时拒绝延长，不能冻结帧或倒序写入',()=>{
  const a={frames:[{actors:[{id:'a'}],events:[{type:'cue'}]},{actors:[{id:'a'}]}]}
  assert.throws(()=>remap(a,'a',[0,.5,1]),/延片/)
  assert.throws(()=>remap(a,'a',[0,0,1]),/递增/)
})

test('受力后上身跟随，脚印、箱子和骨长保持，未受力时不附加惯性',()=>{
  const frames=Array.from({length:48},(_,i)=>{
    const z=Math.min(i,8)*.04+Math.max(0,i-8)*.01
    const joints={Pelvis:[0,.8,z],Spine:[0,.9,z],Chest:[0,1,z],Neck:[0,1.2,z],Head:[0,1.4,z]}
    for(const [s,x] of [['Left',.1],['Right',-.1]]){
      for(const [j,y] of [['UpperArm',1.2],['Forearm',1],['Hand',.75],['Foot',.05]])joints[s+j]=[x,y,z]
    }
    return {actors:[{id:'other',joints,rotations:{}}]}
  })
  const t={frames,metadata:{sustain:{}},systems:{rigid:{mass:1}}}
  const raw={source:'demo',id:'other',fps:24,frames:frames.map((f,i)=>({
    joints:f.actors[0].joints,contacts:i>=9&&i<20?[{impulse:2}]:[]}))}
  const next=followThrough(t,raw)
  assert.deepEqual(next.systems,t.systems)
  assert.deepEqual(next.frames[8],t.frames[8])
  assert.ok(next.frames[18].actors[0].joints.Head[2]>t.frames[18].actors[0].joints.Head[2])
  for(const [i,row] of next.frames.entries()){
    const j=row.actors[0].joints
    assert.deepEqual(j.LeftFoot,t.frames[i].actors[0].joints.LeftFoot)
    assert.ok(Math.abs(dist(j.Pelvis,j.Head)-.6)<1e-9)
  }
  assert.ok(Math.abs(next.metadata.sustain.body.angles.at(-1))<.01)
  assert.throws(()=>followThrough(t,{...raw,frames:raw.frames.map(f=>({...f,contacts:[]}))}),/受力/)
})

test('签名检查先于任何求解，空过走位直接保留原版',async()=>{
  const project={metadata:{grade:{id:'a',supports:[{}]}},frames:[{actors:[{id:'a'}]}]}
  const request={id:'a',boxId:'box',signature:'bad'}
  let calls=0
  const mock=()=>{calls++;return {measured:{contacts:[]}}}
  await assert.rejects(sustain(project,request,null,mock),/摘要/)
  assert.equal(calls,0)
  const result=await sustain(project,{...request,signature:await signature(project)},null,mock)
  assert.equal(calls,1)
  assert.equal(result.result,undefined)
})
