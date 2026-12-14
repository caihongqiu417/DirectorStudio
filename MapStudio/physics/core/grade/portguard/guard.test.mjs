import test from 'node:test'
import assert from 'node:assert/strict'
import {judge,lateralAxis,tryGuard,signature} from './index.mjs'

test('自动横移方向只依赖当前骨盆首末位置',()=>{
  const id='walker',pose=Pelvis=>({actors:[{id,joints:{Pelvis}}]})
  const source={frames:[pose([3,0,0]),pose([3,1,5])]}
  assert.deepEqual(lateralAxis(source,id),[1,0,0])
  source.frames.reverse()
  assert.deepEqual(lateralAxis(source,id),[-1,0,0])
  source.frames[1]=source.frames[0]
  assert.equal(lateralAxis(source,id),null)
})

test('先校验工程快照，再打开求解器',async()=>{
  const t={title:'原作'}
  let calls=0
  const open=()=>{calls++}
  const stale=await signature(t)
  t.title='另一个版本'
  for(const value of [undefined,stale])await assert.rejects(tryGuard(t,{signature:value},open),/签名/)
  assert.equal(calls,0)
})

test('穿插减少仍需保留推箱、地面、门布和其他物体',()=>{
  const a={shin:100,sole:0,shaft:0,pad:0,heelDrift:.5,toeDrift:.4,stanceError:1,footBelow:.3,
    support:0,heelError:3,hits:2,gate:0,cloth:0,contacts:[],wet:10,boxWet:0,boxLowest:0}
  const b={...a,shin:.6}
  assert.deepEqual(judge(a,b),[])
  for(const change of [{shin:2},{sole:2},{hits:0},{pad:1},{footBelow:2},{stanceError:1.4},{gate:1},
    {cloth:1},{heelDrift:2},{boxWet:1},{contacts:['新障碍']},{boxLowest:-1}]){
    assert.ok(judge(a,{...b,...change}).length)
  }
})
