import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localModelPlanner,rulePlanner } from '../../../app/lookdev/local-light/planner.js'
const visible=[{id:'b',name:'阅读桌'},{id:'c',name:'庭院石柱'}]
const brief={visible,text:'让阅读桌更亮、更暖，但保护庭院石柱',selected:[],painted:false}
test('组合主次、冷暖与保护范围',async()=>{
  const p=await rulePlanner.plan(brief)
  assert.deepEqual(p.targetIds,['b']);assert.deepEqual(p.protectIds,['c'])
  assert.ok(p.intent.exposureEV>0);assert.equal(p.intent.temperature,'warm')
})
test('画笔具有优先权，色温可以独立调整',async()=>{
  const p=await rulePlanner.plan({...brief,painted:true,text:'改成偏冷的侧光'})
  assert.deepEqual(p.targetIds,[])
  assert.deepEqual(p.intent,{exposureEV:0,temperature:'cool'})
})
test('描述不明确或匹配多个候选时要求选择',async()=>{
  await assert.rejects(rulePlanner.plan({...brief,text:'调亮花架'}))
  await assert.rejects(rulePlanner.plan({...brief,text:'调亮石柱',visible:[...visible,{id:'d',name:'入口石柱'}]}))
  await assert.rejects(rulePlanner.plan({...brief,text:'看看阅读桌'}))
})
test('拒绝远程模型与远端代理',async t=>{
  assert.throws(()=>localModelPlanner('https://example.com'))
  t.mock.method(globalThis,'fetch',async()=>Response.json({ready:true,local:false}))
  const planner=localModelPlanner('http://127.0.0.1:47960')
  await assert.rejects(planner.plan(brief),/本机模型/)
})
test('按名称找受光物件时，字段合法也须拒绝不可见的 ID',async t=>{
  t.mock.method(globalThis,'fetch',async(path:RequestInfo|URL,opts?:RequestInit)=>{
    if(String(path).endsWith('status'))return Response.json({ready:true,local:true})
    const req=JSON.parse(String(opts?.body))
    assert.deepEqual(req.schema.properties.targetIds.items.enum,['b','c'])
    return Response.json({plan:{brightness:'raise',stops:1,temperature:'warm',targetIds:['invented']}})
  })
  const planner=localModelPlanner('http://127.0.0.1:47960')
  await assert.rejects(planner.plan(brief),/不可见/)
})
test('笔迹已绑定时拒绝多报的对象字段，即使其 ID 真实可见',async t=>{
  const photometry={brightness:'lower',stops:.6,temperature:'cool'}
  let plan:Record<string,unknown>={...photometry,targetIds:['b']}
  t.mock.method(globalThis,'fetch',async(path:RequestInfo|URL,opts?:RequestInit)=>{
    if(String(path).endsWith('status'))return Response.json({ready:true,local:true})
    const req=JSON.parse(String(opts?.body))
    assert.deepEqual(req.schema.required,['brightness','stops','temperature'])
    assert.ok(!req.messages[1].content.includes('庭院石柱'))
    return Response.json({plan})
  })
  const planner=localModelPlanner('http://127.0.0.1:47960')
  const painted={...brief,painted:true,text:'让笔刷经过的表面退到次要位置，光线清冷一些'}
  await assert.rejects(planner.plan(painted),/字段与当前选区不一致/)
  plan={...photometry,protectIds:['c']}
  await assert.rejects(planner.plan(painted),/字段与当前选区不一致/)
  plan=photometry
  const result=await planner.plan(painted)
  assert.deepEqual(result.intent,{exposureEV:-.6,temperature:'cool'})
  assert.deepEqual(result.targetIds,[])
  assert.deepEqual(result.protectIds,[])
})
test('同句显式保护仍绑定真实对象，不向模型索取已知 ID',async t=>{
  t.mock.method(globalThis,'fetch',async(path:RequestInfo|URL,opts?:RequestInit)=>{
    if(String(path).endsWith('status'))return Response.json({ready:true,local:true})
    assert.deepEqual(JSON.parse(String(opts?.body)).schema.required,['brightness','stops','temperature'])
    return Response.json({plan:{brightness:'raise',stops:.7,temperature:'warm'}})
  })
  const result=await localModelPlanner('http://127.0.0.1:47960').plan({...brief,selected:['b']})
  assert.deepEqual(result.targetIds,['b']);assert.deepEqual(result.protectIds,['c'])
})
