import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewTrial} from './decision.mjs'

const take={status:'preview',mm:1,candidate:'sample',result:{frames:2,boxTravel:20,digest:'history',hitTicks:[]},
  replay:'history',reasons:[]}
const sample={source:'sample',mode:'preview',mm:1,horizontalMM:20,overlap:[],closest:{gapMM:.3}}
function sampleRows(between){
  return [{tick:0,checks:1,rows:between?[{start:0,end:0,between}]:[]}]
}
test('两个整帧均分开时仍须保留帧间穿插和未决',()=>{
  const crossed=reviewTrial(take,sample,sampleRows(1))
  assert.deepEqual(crossed.whole,[])
  assert.deepEqual(crossed.between,[0])
  assert.equal(crossed.requiresReview,true)
  const unknown=reviewTrial(take,sample,sampleRows(-1))
  assert.deepEqual(unknown.unknown,[0])
  assert.equal(unknown.requiresReview,true)
})
test('无穿插也必须保留原验收结论，不批准预览或重写输入',()=>{
  const requests={...take,reasons:['推箱接触改变']}
  const record=reviewTrial(requests,sample,sampleRows(0))
  assert.equal(record.requiresReview,true)
  assert.deepEqual(record.reasons,requests.reasons)
  assert.equal(record.status,'preview')
  assert.notEqual(record.reasons,requests.reasons)
  assert.equal(reviewTrial(take,sample,sampleRows(0)).status,'preview')
})
test('拒绝不匹配的位移、候选、重放、漏帧和异常分类',()=>{
  for(const diff of [{source:'other'},{mm:5},{horizontalMM:23},{closest:{gapMM:NaN}}]){
    assert.throws(()=>reviewTrial(take,{...sample,...diff},sampleRows(0)))
  }
  assert.throws(()=>reviewTrial({...take,replay:'other'},sample,sampleRows(0)))
  assert.throws(()=>reviewTrial(take,sample,[]))
  assert.throws(()=>reviewTrial(take,sample,sampleRows(3)))
})
