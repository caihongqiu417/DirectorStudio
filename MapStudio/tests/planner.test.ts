import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,compile,observe,pathSchema,perception,Session,task,type Selection} from '../sdk/index.js'

const session=new Session({...blank(),nodes:[
  {id:'wall',name:'外墙',body:{kind:'shape'}},
  {id:'lower',name:'下层',body:{kind:'shape'},locked:true},
]})
const site=compile(session.world)
const screen:Selection={ids:['wall'],stroke:{tool:'brush',points:[[1,2]],radius:.3,
  surface:{ids:['wall','lower'],samples:[[1,2,2],[1,4,2]]}}}

function grammar(selection:Selection){
  const result=task(site,{selection},'向右移动 1 米')
  const properties=result.schema.properties as Record<string,any>
  const choices:any[]=properties.actions.items.oneOf
  const verbs=choices.flatMap(v=>v.properties.action.enum??[v.properties.action.const])
  return {properties,choices,verbs}
}
test('visible face grammar only exposes editable names from the surface and current selection',()=>{
  const {properties,choices,verbs}=grammar(screen)
  assert.deepEqual(verbs.sort(),['duplicate','edit','lock','remove','unlock'])
  for(const entry of choices)assert.deepEqual(entry.properties.target.enum,['selection','外墙'])
  assert.equal(properties.title,undefined)
  assert.equal(properties.story,undefined)
  assert.throws(()=>grammar({...screen,ids:['unknown']}),/目标/)
})
test('ground strokes exclude global edits while free authoring retains them',()=>{
  const limited=grammar({ids:[],stroke:{tool:'line',radius:2,points:[[0,1],[2,3]]}})
  const free=grammar({ids:[]})
  for(const verb of ['sky','sea','coast','land']){
    assert.equal(limited.verbs.includes(verb),false)
    assert.equal(free.verbs.includes(verb),true)
  }
  for(const verb of ['path','brush','scatter','redraw'])assert.ok(limited.verbs.includes(verb))
  assert.ok(free.properties.title&&free.properties.story)
})
test('plan detections map bounding boxes and ordered line vertices to percentages once',async()=>{
  const ref={board:{role:'plan' as const,angle:'',name:'校准',id:'map'},image:'fixture'}
  const plan={regions:[{bbox_2d:[250,0,749,500],label:'场地'}],
    lines:[{points:[[999,0],[500,750],[0,999]],label:'小径'}]}
  const signal=new AbortController().signal
  const obs=await observe(async input=>{
    assert.equal(input.vision,true)
    return {plan,model:'test'}
  },ref,signal)
  assert.equal(obs.image,'')
  assert.deepEqual(JSON.parse(obs.observation!),{
    regions:[{label:'场地',at:[50,25],sizePercent:[49.9,50.1]}],
    lines:[{label:'小径',points:[[100,0],[50.1,75.1],[0,100]]}],
  })
  await assert.rejects(observe(async()=>({plan:{...plan,lines:[{points:[[0,0],[1000,0]],label:'路'}]},model:'test'}),ref,signal))
})
test('planner sees selected building entry and transformed road endpoints',()=>{
  const local=compile(new Session({...blank(),nodes:[
    {id:'road',name:'路',position:[1,0,4],scale:[2,1,2],body:{kind:'path',points:[[2,3],[5,6]]}},
    {id:'hall',name:'大堂',body:{kind:'building',floors:3,entry:'through'}},
  ]}).world)
  const input=task(local,{selection:{ids:['hall']}},'关闭入口')
  const message=String(input.messages[1].content)
  assert.match(message,/"startXZ":\[5,10\],"endXZ":\[11,16\]/)
  assert.match(message,/"floors":3,"entry":"through"/)
})
test('style, asset and view references cannot leak a numeric landmark as a map coordinate',async()=>{
  for(const role of ['style','view','asset'] as const){
    const ref={board:{role,angle:'',name:'reference',id:'ref'},image:'fixture'}
    const schema=perception(ref).schema
    assert.equal(schema.additionalProperties,false)
    assert.doesNotMatch(JSON.stringify(schema),/"(?:x|y|landmarks|points|bbox_2d)"/)
    const provider=async()=>({model:'test',plan:{scene:'',palette:'',lighting:'',landmarks:[{subject:'树',x:400,y:20}]}})
    await assert.rejects(observe(provider,ref,new AbortController().signal))
  }
})
test('perspective task describes every supported route kind',()=>{
  const input=task(site,{selection:{ids:[]}},'调整场景',[{
    board:{id:'ref',name:'图',angle:'',role:'view'},image:'',observation:'{}',
  }])
  const prompt=String(input.messages[1].content)
  for(const use of pathSchema.shape.use.unwrap().options)assert.ok(prompt.includes(use))
})
