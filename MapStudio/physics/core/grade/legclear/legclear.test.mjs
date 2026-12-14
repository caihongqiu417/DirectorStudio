import test from 'node:test'
import assert from 'node:assert/strict'
import {pressure,balance} from './balance.mjs'
import {legclear,signature} from './index.mjs'
import {dist} from '../../../actors/math.mjs'

const id='舞者丙',boxId='换位'
function sample(bias=0){
  const joints={LeftThigh:[bias,.78,0],LeftShin:[bias,.39,.1],LeftFoot:[bias,0,0],
    LeftToes:[bias,0,.1],Pelvis:[bias,.9,0],RightFoot:[bias+.2,.1,0]}
  const frames=Array.from({length:12},()=>({actors:[{id,joints:structuredClone(joints),rotations:{}}]}))
  const supports=[{side:'Left',start:3,end:11}]
  const take={fps:24,metadata:{grade:{id,supports}},systems:{},frames}
  const raw={id,boxId,fps:24,frames:frames.map((_,i)=>({legs:{Left:{knee:joints.LeftShin,
    actualKnee:[bias,.39,.08],support:i>=3,impulse:i>=4?.3:0}}}))}
  return {take,raw}
}

test('换位、另一侧和不同名字，仍锁定锚脚及骨长',()=>{
  for(const d of [0,11.4,-12.5]){
    const {take,raw}=sample(d)
    const {shifts}=pressure(take,raw,{progress:.3})
    const result=balance(take,id,shifts)
    const [a,b]=[take,result].map(t=>t.frames.at(-1).actors[0].joints)
    assert(b.LeftShin[2]<a.LeftShin[2])
    for(const key of ['LeftFoot','LeftToes'])assert.deepEqual(a[key],b[key])
    for(const [p,q] of [['LeftThigh','LeftShin'],['LeftShin','LeftFoot']])
      assert(Math.abs(dist(a[p],a[q])-dist(b[p],b[q]))<1e-10)
    assert.equal(b.Pelvis[0],d)
    assert.deepEqual(result.frames.slice(0,3),take.frames.slice(0,3))
  }
})

test('离箱或轻触时不改，拒绝摘要改变及过大幅度',async()=>{
  const {take,raw}=sample()
  raw.frames.forEach((f,i)=>{if(i!==7)f.legs.Left.impulse=0})
  raw.source=await signature(take)
  const request={signature:raw.source,proof:await signature(raw),id,boxId}
  assert.equal((await legclear(take,raw,request)).project,undefined)
  assert.throws(()=>pressure(take,raw,{capMM:85}),/参数/)
  assert.equal(pressure(take,raw,{shortGain:.2}).rows.length,1)
  raw.frames[9].legs.Left.impulse=1
  await assert.rejects(legclear(take,raw,request),/摘要/)
})

test('双支撑无法独立抬起，拒绝输出',()=>{
  const {take,raw}=sample()
  const {shifts}=pressure(take,raw)
  take.metadata.grade.supports.push({side:'Right',start:8,end:10})
  assert.throws(()=>balance(take,id,shifts),/另一脚/)
})
