import test from 'node:test'
import assert from 'node:assert/strict'
import {deflect,signature,contactPlan} from './index.mjs'
import {transfers} from './walk.mjs'

function setup(){
  const id='临时演员',boxId='方箱'
  const intervals=[[0,2],[5,7],[10,13],[16,19],[22,30],[33,38],[42,46],[50,54]]
  const supports=intervals.map(([start,end],i)=>({start,end,side:i%2?'Right':'Left'}))
  const take={fps:24,metadata:{grade:{id,supports}},systems:{rigid:{proxies:[{actor:id,id:'p',joint:'RightShin'}]}},
    frames:Array.from({length:55},()=>({actors:[{id}]}))}
  const raw={fps:24,id,boxId,frames:take.frames.map((_,tick)=>({tick,contacts:[],
    joints:{Pelvis:[0,1,tick*.025]},box:{position:[-.3,.3,.9]}}))}
  const hit={a:'p',b:boxId,impulse:.5}
  return {take,raw,id,boxId,hit}
}

test('只认实际受力的目标箱体和同一演员，跨侧重新确定偏移方向',()=>{
  const {take,raw,id,boxId,hit}=setup()
  const req={id,boxId}
  raw.frames[22].contacts=[{...hit,b:'另一个物品'},{...hit,impulse:0},{...hit,a:'别人的脚'}]
  assert.equal(contactPlan(take,raw,req),undefined)
  raw.frames[23].contacts=[hit]
  const plan=contactPlan(take,raw,req)
  assert.equal(plan.tick,23)
  assert.equal(plan.axis[0],1)
  raw.frames[23].box.position[0]=.3
  assert.equal(contactPlan(take,raw,req).axis[0],-1)
})

test('承重脚横移保持常量，受阻后单独换步，骨盆回到原路',()=>{
  const {take,raw,id,boxId,hit}=setup()
  raw.frames[23].contacts=[hit]
  const plan=contactPlan(take,raw,{id,boxId})
  const ret=transfers(take,plan,{approach:.16,release:.08,returnPart:1})
  for(const {side,start,end} of take.metadata.grade.supports)
    for(let i=start;i<=end;i++)assert.equal(ret[i][side],ret[start][side])
  assert.equal(ret[0].torso,0)
  assert.equal(ret[30].torso,.16)
  assert.equal(ret[33].Right,.24)
  assert.equal(ret.at(-1).torso,0)
  const late=transfers(take,plan,{release:.08,returnPart:1})
  assert(late.slice(0,31).every(f=>Object.values(f).every(x=>x===0)))
  assert.throws(()=>transfers(take,plan,{delay:4}),/跳过/)
})

test('签名不符时不改工程，未接触不产生提案',async()=>{
  const {take,raw,id,boxId}=setup()
  raw.source=await signature(take)
  const request={id,boxId,signature:raw.source,proof:await signature(raw)}
  assert.equal((await deflect(take,raw,request)).project,undefined)
  await assert.rejects(deflect(take,raw,{...request,releaseMM:500}),/横移/)
  raw.frames[1].contacts.push({impulse:1})
  await assert.rejects(deflect(take,raw,request),/摘要/)
  assert.equal(await signature(take),request.signature)
})
