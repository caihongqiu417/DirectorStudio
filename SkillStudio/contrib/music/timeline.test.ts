import {test} from 'node:test'
import assert from 'node:assert/strict'
import {previewBuffers} from './timeline.js'
import {auditionStems} from './interactive.js'
import {compose} from './scores.js'
import {musicDuration} from './types.js'

test('飞行跨循环、边缘出手和第一次循环的下一轮预读',()=>{
  const r=compose(false),d=musicDuration(r),rate=48000,n=Math.round(d*rate)
  const e=[{kind:'flight',time:d-3.5,duration:6,seed:7},{kind:'release',time:.014,duration:.4,seed:8}]
  const test=previewBuffers({r,e,rate,musicDb:-3})
  assert.equal(test.left.length,2*n)
  const ref=auditionStems(r,[...e,...e.map(x=>({...x,time:x.time+d})),{...e[1],time:2*d+.014}],2*d+.2,rate)
  for(const key of ['left','right'] as const){
    for(const pair of [[test,ref],[test.sfx,ref.sfx],[test.music,ref.music]]){
      const actual=pair[0][key],expected=pair[1][key]
      let delta=0
      for(let i=0;i<rate*.1;i++){
        delta=Math.max(delta,Math.abs(actual[n+i]-expected[2*n+i]),Math.abs(actual[2*n-1-i]-expected[2*n-1-i]))
      }
      assert.ok(delta<.00004,'接缝与连放最大差 '+delta)
    }
  }
})

test('导入极长、极密的声音先拦截，曲外事件不扩展循环',()=>{
  const r=compose(false),rate=16000,d=musicDuration(r)
  const hit={kind:'charge',time:3,duration:120,seed:47}
  assert.throws(()=>previewBuffers({r,e:Array(512).fill(hit),rate,musicDb:-3}),/试听/)
  const out=previewBuffers({r,e:[{...hit,time:d+1}],rate,musicDb:-3})
  assert.equal(out.sfx.left.length,d*rate);assert.ok(out.sfx.left.every(x=>!x))
})
