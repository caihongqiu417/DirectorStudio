import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Session,blank,type Provider,type View} from '../sdk/index.js'
import {readCard,stage,recommendSets} from '../sdk/minisets/index.js'
import {checkedMedia,digest} from '../app/files.js'
import {matchingSets,starters} from '../app/sets/shelf.js'
import {nudge,SetPlacement} from '../app/sets/placement.js'

const asset=async(name:string)=>Uint8Array.from(await readFile(new URL('../data/sets/'+name,import.meta.url))).buffer
test('现成搭配按目录逐张查来源，落地、取消、微调后保留编号和媒体',async()=>{
  assert.equal(starters.length,12)
  for(const row of starters){
    const data=await asset(row.key+'.json')
    assert.equal((await digest(data)).slice(0,20),row.key)
    assert.ok((await asset(row.key+'.webp')).byteLength>100)
    const world=readCard(JSON.parse(new TextDecoder().decode(data)))
    assert.equal(row.title,world.title)
    assert.deepEqual(row.names,world.nodes.map(n=>n.name))
    const media=new Map<string,Blob>()
    for(const a of world.assets){
      assert.ok(a.source&&a.license)
      media.set(a.hash,await checkedMedia(a,await asset(a.hash+'.glb')))
    }
    const session=new Session(blank()),first=session.world
    const set=new SetPlacement(row,{world,media}),pose={at:[0,0] as [number,number],yaw:0,settle:false}
    const plan=set.plan(session,undefined,pose)
    set.laid={plan,token:stage(session,plan).id,...pose}
    for(const yaw of [15,105,255]){
      const next={...pose,yaw}
      const revised=set.checked(session,undefined,next)
      assert.deepEqual(revised.ids,plan.ids)
      set.laid={plan:revised,token:session.propose(revised.ops).id,...next}
    }
    const good=session.preview
    assert.throws(()=>set.checked(session,undefined,{...pose,at:[6000,0]}))
    assert.equal(session.preview,good)
    session.discard(good!.id)
    assert.equal(session.world,first)
  }
})
test('微调按当前镜头，正俯视上北下南',()=>{
  const view:View={eye:[0,25,0],target:[0,0,0],fov:45,aspect:1}
  assert.deepEqual(nudge(view,[0,0],.1,.1),[.1,-.1])
  assert.deepEqual(nudge({...view,eye:[0,3,-4]},[0,0],.1,.1),[-.1,.1])
})
test('搭配推荐不交出稳定编号、排除整组、拒绝错号和取消过期建议',async()=>{
  const choices=[{title:'野餐',names:['椅子','食物'],id:'private-key'},{title:'歇脚',names:['椅子'],id:'private-id'}]
  const brief={purpose:'歇脚',props:['椅子'],exclude:'别带吃的'}
  const run=async(answer:unknown)=>{
    let i=0
    const provider:Provider=async task=>{
      const text=JSON.stringify(task.messages)
      assert.ok(!text.includes('private-'))
      if(i===2)assert.ok(!text.includes('野餐'))
      return {model:'test',plan:[brief,{remove:['食物']},answer][i++]}
    }
    return recommendSets(choices,'坐下歇脚，别带吃的',provider,new AbortController().signal)
  }
  assert.deepEqual(await run({match:'椅子',choices:['2']}),[choices[1]])
  assert.deepEqual(await run({match:'帽子',choices:['2']}),[])
  await assert.rejects(run({match:'椅子',choices:['1']}))
  const controller=new AbortController()
  const pending=recommendSets(choices,'歇脚',async()=>{
    controller.abort()
    return {model:'test',plan:brief}
  },controller.signal)
  await assert.rejects(pending,{name:'AbortError'})
  assert.equal(matchingSets(starters,'来点覆盆子',false).length,0)
  assert.ok(matchingSets(starters,'覆盆子').length)
})
