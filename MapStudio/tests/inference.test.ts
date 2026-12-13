import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'

const {Inference}=await import(new URL('../server/inference.mjs',import.meta.url).href)
function deferred(){
  let resolve!:()=>void
  const promise=new Promise<void>(done=>{resolve=done})
  return {promise,resolve}
}

test('local model switches wait for active inference and cancellation releases the queue',async t=>{
  const events:string[]=[]
  const entered=deferred(),release=deferred()
  class Probe extends Inference{
    settings(){return {model:'text',vision:{model:'vision'}}}
    async launch(config:{model:string}){
      events.push('launch '+config.model)
      const child=new EventEmitter()
      this.child=Object.assign(child,{kill(){
        events.push('stop '+config.model)
        setImmediate(()=>child.emit('exit'))
      }})
      child.once('exit',()=>{
        events.push('exit '+config.model)
        this.child=null
        this.start=null
      })
      return 'http://127.0.0.1:1/fake'
    }
  }
  // No weights, credentials or network activity. Resolve the first call by hand.
  let call=0
  t.mock.method(globalThis,'fetch',async (_:string,init:RequestInit)=>{
    const {model}=JSON.parse(String(init.body))
    events.push('call '+model)
    if(++call===1){entered.resolve();await release.promise}
    if(call===3)throw Error('expected failure')
    events.push('done '+model)
    return Response.json({choices:[{message:{content:'{}'},finish_reason:'stop'}]})
  })
  const model=new Probe()
  const signal=new AbortController().signal
  const cancelled=new AbortController()
  const first=model.chat({vision:true},signal)
  await entered.promise
  const stale=model.chat({},cancelled.signal)
  cancelled.abort()
  const second=model.chat({},signal)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(events,['launch vision','call vision'])
  release.resolve()
  assert.equal((await first).timing.mode,'cold')
  await assert.rejects(stale,{name:'AbortError'})
  assert.equal((await second).model,'text')
  assert.deepEqual(events,['launch vision','call vision','done vision','stop vision','exit vision','launch text','call text','done text'])
  await assert.rejects(model.chat({},signal),/expected failure/)
  assert.equal((await model.chat({},signal)).timing.mode,'warm')
  model.close()
  await assert.rejects(model.chat({},signal),/关闭/)
})
