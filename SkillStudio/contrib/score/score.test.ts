import test from 'node:test'
import assert from 'node:assert/strict'
import {compileScore,type Score} from './index.js'

const clip:Score={
  version:1,fps:30,entry:'a',
  nodes:[{id:'a',op:'cue',channel:'action',name:'抬手',frames:12},
    {id:'b',op:'cue',channel:'vfx',name:'星环',frames:20}],
  edges:[{from:'a',port:'done',to:'b'}]
}
test('跳帧与半开区间',()=>{
  const take=compileScore(clip)
  assert.ok(take.ok)
  assert.deepEqual(take.sample(12).active.map(e=>e.node),['b'])
  assert.equal(take.sample(0).active[0].node,'a')
  assert.equal(take.between(-1,12).length,2)
  assert.equal(take.sample(32).active.length,0)
})
test('断开分支也检查循环',()=>{
  const bad=compileScore({...clip,edges:[{from:'b',port:'done',to:'b'}]})
  assert.equal(bad.ok,false)
  assert.ok(bad.diagnostics.some(d=>d.code==='cycle'))
})
