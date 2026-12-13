import test from 'node:test'
import assert from 'node:assert/strict'
import {sphereBoxGap,supportStats,suggestRoute} from './index.mjs'

test('世界盒中心、换位转向和角点',()=>{
  const box={position:[3,-2,5],size:[1,2,4],rotation:[0,Math.SQRT1_2,0,Math.SQRT1_2]}
  const equal=(p,g)=>assert.ok(Math.abs(sphereBoxGap(p,.05,box)-g)<1e-9)
  equal([5.05,-2,5],0)
  equal([5,-2,5],-.05)
  equal([3,-2,5],-.55)
  equal([5.03,-2,5.54],0)
  assert.throws(()=>sphereBoxGap([3,-2,5],.1,{...box,rotation:[0,0,0,0]}),/四元数/)
})

test('按每段首次承重分别量脚跟、脚尖和求解后的代理，片头片尾保留未知',()=>{
  const rows=[0,1,2,3].map(i=>{
    const pad=k=>({point:[0,2*i,i*k/1000],gapMM:i})
    return {feet:{Left:{heel:pad(1),toe:pad(2),proxy:pad(3),followMM:i}}}
  })
  const [a,b]=supportStats(rows,[{side:'Left',start:0,end:2},{side:'Left',start:3,end:3}])
  assert.deepEqual(a.toe.edgeGapMM,[null,0,2,3])
  assert.equal(a.heel.driftMM,2)
  assert.equal(a.proxy.driftMM,6)
  assert.equal(a.toe.driftMM,4)
  assert.deepEqual(b.proxy.edgeGapMM,[2,3,3,null])
  assert.equal(b.proxy.driftMM,0)
  assert.throws(()=>supportStats(rows,[{side:'Left',start:3,end:5}]),/越界/)
})

test('不能靠避开道具、换接触对象、牺牲其他帧或推不动箱子消除偏差',()=>{
  const ref={name:'A',counts:{box:10,cloth:0,gate:0,actorWet:13,boxWet:9},displacementMM:50,translationMM:[50,0],
    atReferenceWorst:{tick:3,side:'Right',heel:{boxMM:-22},toe:{boxMM:-9}},
    heelIntrusionMM:22,toeIntrusionMM:40,followMM:23,stanceGapMM:1,stanceDriftMM:1}
  const good={...ref,name:'B',toeIntrusionMM:11,heelIntrusionMM:10,followMM:12}
  const bad=[{counts:{...ref.counts,box:0}},{counts:{...ref.counts,cloth:1}},{displacementMM:20,translationMM:[20,0]},
    {translationMM:[-50,0]},{translationMM:[0,50]},
    {atReferenceWorst:{...ref.atReferenceWorst,toe:{boxMM:-11}}},
    {followMM:55},{stanceDriftMM:4},{limited:true}].map((v,i)=>({...good,...v,name:'reject'+i}))
  assert.equal(suggestRoute(ref,bad).suggestion,null)
  assert.equal(suggestRoute(ref,[...bad,good]).suggestion,'B')
  assert.equal(suggestRoute(ref,[ref]).suggestion,null)
  assert.throws(()=>suggestRoute(ref,[{...good,followMM:NaN}]),/缺项/)
  assert.throws(()=>suggestRoute(ref,[{...good,atReferenceWorst:{tick:3,side:'Left'}}]),/同帧/)
})
