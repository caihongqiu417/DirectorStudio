import {TemporalWorker} from '../stream/worker.mjs'
import {FastTemporalWorker} from './worker.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const root=resolve(process.argv[2])
const images=await Promise.all(Array.from({length:48},async (_,i)=>
  (await readFile(join(root,'proof02/legacy',i+'.jpg'))).toString('base64')))
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
async function test(Worker){
  const w=new Worker(process.env.ZAOJING_STREAM_WEIGHTS,process.env.ZAOJING_VIDEO_PYTHON)
  const c=new AbortController(),results=[]
  async function call(index,extra={}){
    const r=await w.frame({image:images[index%48],pass:'surface',revision:0,steps:3,
      stream:'test',index,...extra},c.signal)
    results.push({index:r.index,hash:digest(r.image),reset:r.reset,palette:r.palette,reference:r.reference})
    return r
  }
  try{
    assert(w.enabled)
    const first=call(0)
    await assert.rejects(call(1))
    const original=await first
    for(let i=1;i<48;i++)assert(!(await call(i)).reset)
    for(const [index,extra] of [[48,{steps:2}],[49,{steps:3}],[50,{revision:1}],
      [52,{}],[53,{stream:'other'}],[54,{reset:true}],[55,{stream:''}],[56,{stream:'isolated'}]]){
      assert((await call(index,extra)).reset)
    }
    const seed=await call(0,{first:images[1],calibrate:true})
    assert(seed.palette&&seed.reference)
    assert((await call(1)).palette)
    assert(!(await call(2,{pass:'block'})).palette)
    const isolated=await call(0,{stream:''})
    assert.equal(isolated.image,original.image)
    const pending=call(1)
    c.abort()
    await assert.rejects(pending)
    assert(!w.active&&!w.child)
    return results
  }finally{w.close()}
}
const original=await test(TemporalWorker),native=await test(FastTemporalWorker)
assert.deepEqual(native,original)
await writeFile(join(root,'pipe-check.json'),JSON.stringify(native,null,2))
console.log('JSON worker parity',native.length)
