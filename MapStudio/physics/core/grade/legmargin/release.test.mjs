import {test} from 'node:test'
import assert from 'node:assert/strict'
import {release} from './index.mjs'

function fixture(side='Left'){
  const w={side,start:6,end:14},id='甲',joint=side+'Thigh',boxId='玄关柜'
  const take={fps:24,metadata:{grade:{supports:[w]}},systems:{rigid:{proxies:[{id:'proxy',actor:id,joint}]}}}
  const raw={id,boxId,frames:Array.from({length:15},(_,i)=>({
    joints:{Pelvis:[3-i*.1,.9,5],[side+'Shin']:[3-i*.1,.45,5]},
    box:{position:[1.3,.2,5]},
    contacts:[{a:'proxy',b:boxId,impulse:.2}]}))}
  const audit={perBone:{[joint]:{frames:[7,8,9,10,11,12,13,14]}}}
  return {take,raw,audit}
}

test('换演员侧和行进方向，保留受力起点之前的姿势',()=>{
  for(const side of ['Left','Right']){
    const {take,raw,audit}=fixture(side)
    const r=release(take,raw,audit)
    assert.equal(r.start,7)
    assert.equal(r.end,14)
    assert(r.shifts.slice(0,7).every(v=>!Object.keys(v).length))
    assert.deepEqual(r.shifts.at(-1)[side],[.032,0,0])
    for(const row of raw.frames){
      for(const p of Object.values(row.joints))p[0]*=-1
      row.box.position[0]*=-1
    }
    assert.deepEqual(release(take,raw,audit).shifts.at(-1)[side],[-.032,0,0])
  }
})

test('没有实际冲量、入箱时间过短或双支撑都不修改',()=>{
  const {take,raw,audit}=fixture()
  raw.frames[13].contacts=[]
  assert.equal(release(take,raw,audit),undefined)
  raw.frames[13].contacts=raw.frames[14].contacts
  audit.perBone.LeftThigh.frames.pop()
  assert.equal(release(take,raw,audit),undefined)
  audit.perBone.LeftThigh.frames.push(14)
  take.metadata.grade.supports.push({side:'Right',start:11,end:14})
  assert.equal(release(take,raw,audit),undefined)
  assert.throws(()=>release(take,raw,audit,{pullMM:70}),/无效/)
})
