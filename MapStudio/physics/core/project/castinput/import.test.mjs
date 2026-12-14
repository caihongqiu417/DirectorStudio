import test from 'node:test'
import assert from 'node:assert/strict'
import {sha,readPack,bytesOf} from '../pack.mjs'
import {prepare,handover} from './index.mjs'
import {inspect,inputs} from './load.mjs'

const work=()=>({actors:[{id:'A'},{id:'B'}],props:[{id:'P'}],stage:{},shots:[],dialogue:[],fps:30,duration:12,
  handoffs:[{giver:'B',receiver:'A',giverHand:'Left',receiverHand:'Right',prop:'P',frame:6,carryStart:2,carryEnd:9}],
  future:{label:'保留手写备注'}})
test('原作与未知字段逐字保留，拒绝失效或重复确认',async()=>{
  const original=new TextEncoder().encode(JSON.stringify(work(),null,2)+'\n')
  const action=await prepare(original)
  action.info.paths.push('fake')
  await assert.rejects(action.commit(original,{token:action.token}))
  await assert.rejects(action.commit(original.slice(1),{confirm:true,token:action.token}))
  const choice={confirm:true,token:action.token}
  const results=await Promise.allSettled([action.commit(original,choice),action.commit(original,choice)])
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  const pack=await readPack(results.find(x=>x.value).value)
  assert.deepEqual(pack.parts['project.director'],original)
  const next=await prepare(original)
  next.cancel()
  await assert.rejects(next.commit(original,{confirm:true,token:next.token}))
})
test('摘要引用去重，阻止附件换掉、伪路径或越界读取',async()=>{
  const d=work(),motion=new Uint8Array([20,1,2]),id=await sha(motion)
  d.motion=d.again='bvh:'+id
  let count=0
  const trial=await prepare(bytesOf(d),async name=>{
    count++
    assert.equal(name,'Motions/'+id+'.bvh')
    return motion
  })
  assert.equal(count,1)
  assert.equal(trial.info.paths.length,1)
  await assert.rejects(prepare(bytesOf(d),async()=>new Uint8Array([0])),/不匹配/)
  for(const bad of ['Models/../../file','Media/C:/sound.wav','glb:123']){
    d.other=bad
    await assert.rejects(prepare(bytesOf(d),()=>assert.fail()),/摘要路径|不完整/)
  }
})
test('拒绝不支持的多人、已有修正、故意落空和无效帧段',()=>{
  for(const change of [{giver:'A'},{receiver:'C'},{carryEnd:6},{holdTrack:'x'},{missOnPurpose:true},{frame:2}]){
    const doc=work()
    Object.assign(doc.handoffs[0],change)
    assert.throws(()=>handover(doc))
  }
  const d=work()
  d.actors.push({id:'C'})
  assert.throws(()=>handover(d))
})
test('换位后严格区分持有、放手和结束以后的空档',()=>{
  const timing=handover(work())
  const rows=Array.from({length:12},(_,tick)=>({tick,hands:Array(4),owner:tick<2||tick>=9?'':tick<6?'B':'A'}))
  const summary={frameStats:{cross:{}},sweepStats:{cross:{8:{}},unresolved:1}}
  assert.deepEqual(inspect({rows,summary},timing),{frames:[],intervals:[8],unresolved:1})
  rows[9].owner='A'
  assert.throws(()=>inspect({rows,summary},timing),/持有人/)
})
test('三份实作、重开工程和正反回放报告逐一匹配',{skip:!process.env.SWIVEL_HOME},async()=>{
  const series=[]
  for await(const {counts,info} of inputs(process.env.SWIVEL_HOME)){
    series.push([info.timing.frames,counts.frames.length,counts.intervals.length,counts.unresolved])
  }
  assert.deepEqual(series,[[87,0,3,0],[64,34,35,0],[89,56,57,47]])
})
