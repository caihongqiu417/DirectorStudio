import {test} from 'node:test'
import assert from 'node:assert/strict'
import {judgeFit,windows,optionsFor} from './index.mjs'
import {verifyStepFit} from './check.mjs'

test('第一个修正不会跨进承重，第二次只处理后面另一只脚',()=>{
  for(const side of ['Left','Right']){
    const other=side==='Right'?'Left':'Right'
    const events=[{t:2,side,start:-.01},{t:3,side,start:-.006},{t:4,side,start:-.0005},
      {t:8,side:other,start:-.007}]
    const active=windows(events,null,1,[],15)
    assert.deepEqual(active.map(e=>e.t),[3,4])
    assert.deepEqual(windows(events,null,1,[{side,start:4,end:7}],15),[])
    assert.deepEqual(windows(events,null,1,[],4),[])
    const updated=[{t:1,side:other,start:-.04},{t:8,side,start:-.01},{t:9,side:other,start:-.002}]
    assert.deepEqual(windows(updated,active,0,[],15),[updated[2]])
    assert.equal(events[0].t,2)
  }
})

test('降低峰值仍须减少大于一毫米的帧数，保护承重、刚体、箱轨及环境',()=>{
  const baseline={sole:{depth:11},shin:{depth:16},actual:{depth:.002},drift:.5,toeDrift:.7,
    over1:4,over5:3,energy:260,heelError:10,hit:true,boxWet:100}
  const improved={...baseline,sole:{depth:8},over1:3,energy:200}
  assert.deepEqual(judgeFit(baseline,improved,20,false,.8),[])
  assert.equal(judgeFit(baseline,{...improved,over1:4},20,false,.8).length,1)
  const worse={...improved,actual:{depth:.3},toeDrift:1,boxWet:99}
  assert.equal(judgeFit(baseline,worse,60,true,1).length,5)
  assert.equal(judgeFit(baseline,improved,20,false,4).length,1)
})

test('未绑定工程不展示试拍，浏览器验收模块可以独立加载',()=>{
  assert.deepEqual(optionsFor({}),[])
  assert.equal(typeof verifyStepFit,'function')
})
