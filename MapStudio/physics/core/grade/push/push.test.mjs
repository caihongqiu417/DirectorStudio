import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dist} from '../../../actors/math.mjs'
import {signature,tryPush,judge} from './index.mjs'
import {approach,pivot} from './turn.mjs'
import {compare} from './metrics.mjs'

const id='guest'
const side='Left'
const joints={LeftThigh:[0,1,0],LeftShin:[0,.6,.2],LeftFoot:[0,.2,0]}
const frame={actors:[{id,joints}]}

test('原工程有变时在求解前拒收',async()=>{
  const t={frames:[frame]},prior=await signature(t)
  let count=0
  await assert.rejects(tryPush({...t,title:'新版'},{signature:prior},()=>count++),/签名/)
  assert.equal(count,0)
})

test('从箱子两边经过，膝盖转向相反，髋膝和膝踝长度保持不变',()=>{
  for(const sign of [-1,1]){
    const hit={stats:{side},contacts:[{tick:0,side,part:'Shin'}],centers:[[sign*.3,.1,.2]]}
    const p=approach({frames:[frame]},{id,axis:[1,0,0]},hit)
    const next=pivot(joints,side,p.sign*25)
    assert.ok(next[0]*sign<0)
    for(const anchor of [joints.LeftThigh,joints.LeftFoot]){
      assert.ok(Math.abs(dist(anchor,next)-dist(anchor,joints.LeftShin))<1e-10)
    }
  }
})

test('同样的净位移不掩盖方向与时机',()=>{
  const v=(x,z,tick)=>({centers:[[0,0,0],[x,0,z]],stats:{vector:[x*1000,z*1000],travel:1000,ticks:[tick]}})
  const q=compare(v(1,0,2),v(0,1,7))
  assert.equal(q.angle,90)
  assert.equal(q.retained,1)
  assert.equal(q.onset,5)
  assert.equal(q.overlap,0)
  assert.ok(q.peak>1400)
})

test('保留推箱和减少穿入分别筛选，出现新障碍、支撑异常或丢失接触都拒绝',()=>{
  const a={shin:100,sole:0,support:0,pad:0,shaft:0,footBelow:.3,heelDrift:.6,toeDrift:.7,
    stanceError:1,heelError:2,knee:2,ankle:2,gate:0,cloth:0,contacts:[],ticks:[1,2,3,4],
    wet:16,boxWet:22,boxLowest:.1,travel:500}
  const b={...a,shin:7,sole:3}
  const q={onset:0,overlap:3,angle:4,retained:.88,endpoint:64,peak:420}
  assert.deepEqual(judge(a,b,q),[])
  assert.ok(judge(a,b,q,'clearance').length)
  for(const t of [{footBelow:1},{gate:1},{contacts:['新障碍']},{wet:2},{heelDrift:5},{shaft:2}]){
    assert.ok(judge(a,{...b,...t},q).length)
  }
  for(const c of [{overlap:0},{angle:180},{retained:.06},{peak:1100}]){
    assert.ok(judge(a,b,{...q,...c}).length)
  }
})
