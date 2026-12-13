/** Exercise the optional backend directly, without starting any HTTP service. */
import {TemporalWorker} from './worker.mjs'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const [weights,source]=process.argv.slice(2)
const frame=async i=>(await readFile(join(source,'surface2',i+'-input.jpg'))).toString('base64')
const w=new TemporalWorker(weights,process.env.ZAOJING_VIDEO_PYTHON)
const one=new AbortController(),a=await frame('0024'),b=await frame('0025')
const run=(index,image,extra={})=>w.frame({image,steps:3,revision:1,stream:'view',index,...extra},one.signal)
try{
  const p=run(0,a)
  await assert.rejects(run(1,b))
  const first=await p
  assert.equal(first.reset,true)
  const next=await run(1,b)
  assert.equal(next.reset,false)
  const cold=await run(2,b,{revision:2})
  assert.equal(cold.reset,true)
  assert.notEqual(cold.image,next.image)
  for(const [i,data] of [[3,{}],[5,{}],[6,{stream:'other'}],[7,{stream:'other',reset:true}],[8,{stream:''}]]){
    const res=await run(i,b,data)
    assert(res.reset)
    assert.equal(res.image,cold.image)
  }
  const seed=await run(9,a,{first:b,calibrate:true})
  assert(seed.palette&&seed.reference)
  assert((await run(10,b)).palette)
  const changed=await run(11,a,{pass:'block'})
  assert(changed.reset&&!changed.palette)
  await assert.rejects(run(-1,b))
  await assert.rejects(run(0,'bad'))
  const pending=run(12,b)
  one.abort()
  await assert.rejects(pending)
  assert(!w.active)
  assert.equal(w.child,null)
  console.log('OK: busy, temporal state, seek, revision, view, reset, keyframe, switch, validation and abort')
}finally{w.close()}
