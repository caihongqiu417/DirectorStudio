import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,compile,Session,suggest,type Task,type Provider,type Reference,type IntentContext} from '../sdk/index.js'
import {assignmentScope,bindBrief,parseBrief,readAssignment} from '../sdk/reference-brief.js'
import {task} from '../sdk/planner.js'

const style:Reference={board:{name:'纤维',id:'s',role:'style',angle:''},image:'',
  observation:JSON.stringify({scene:'西边的两座房屋',palette:'屋面铜板',lighting:'晴朗'})}
const view:Reference={board:{name:'布局',id:'v',role:'view',angle:''},image:'',
  observation:JSON.stringify({scene:'右后方',buildings:['五层'],palette:'土墙',lighting:'逆光'})}
const empty=compile(blank()),add:IntentContext={scope:'add',selection:{ids:[]}}
const session=new Session({...blank(),nodes:[
  {id:'tower',name:'看台',body:{kind:'building',wall:'plaster',tiles:'roof'}},
  {id:'fixed',name:'旧房',position:[12,0,0],locked:true,body:{kind:'building'}},
]})
const site=compile(session.world),selected:IntentContext={scope:'selected',selection:{ids:['tower']}}
const signal=new AbortController().signal
const brief={subject:'只建一类房屋',count:1,materialFor:'屋顶',material:'bronze',floors:5,region:'东北'}
const build={action:'build',name:'工坊',width:9,depth:6,roof:'flat',tiles:'bronze',frame:'beam',
  entry:'closed',floors:5,wall:'plaster',at:'东北'}
const results=(...answers:unknown[]):Provider=>async()=>({model:'stub',plan:answers.shift()})
const legal=(t:Task)=>(t.schema.properties as any).actions

test('picture evidence preserves source roles and ignores style location and view palette',()=>{
  const request=readAssignment('建房',[style,view],'add')
  const content=String(request.messages.at(-1)?.content)
  assert.match(content,/屋面铜板/)
  assert.match(content,/右后方/)
  assert.doesNotMatch(content,/西边的两座|土墙/)
  assert.equal(request.vision,undefined)
  assert.equal(assignmentScope(empty,add,[view,style]),'add')
  assert.equal(assignmentScope(site,selected,[style]),'selected')
  for(const refs of [[style,style],[view],[{...style,observation:undefined}],[{...style,observation:'笔记'}],
    [style,{...view,board:{...view.board,role:'plan' as const}}]]){
    assert.equal(assignmentScope(empty,add,refs),undefined)
  }
  assert.equal(assignmentScope(empty,{selection:add.selection},[style]),undefined)
  assert.equal(assignmentScope(empty,{...add,selection:{ids:[],stroke:{tool:'line',points:[[0,0],[1,1]],radius:.1}}},[style]),undefined)
})

test('a request for one house excludes repeated placement and has no coordinate constants',async()=>{
  const input=task(empty,add,'建房',[style,view])
  bindBrief(input,parseBrief(brief),'add',true)
  const schema=legal(input)
  assert.equal(schema.maxItems,1)
  assert.equal(schema.items.oneOf.length,1)
  const keys=schema.items.oneOf[0].properties
  assert.equal(keys.along,undefined)
  assert.equal(keys.count,undefined)
  assert.deepEqual(keys.tiles.enum,['bronze'])
  assert.deepEqual(keys.at.enum,['东北'])
  assert.deepEqual(keys.floors.enum,[5])
  const good={summary:'只加一栋',actions:[build]}
  for(const actions of [[build,build],[{...build,count:3}],[{...build,at:'南'}],[{...build,tiles:'roof'}]]){
    const bad={...good,actions}
    const result=await suggest(results(brief,bad,good),empty,add,'建房',[style,view],signal)
    assert.deepEqual(result.instructions,good)
    assert.equal(result.ops.length,1)
    await assert.rejects(suggest(results(brief,bad,bad),empty,add,'建房',[style,view],signal),/参考要求/)
  }
})

test('selected material slot is the only permitted change and requires author approval',async()=>{
  const edit={...brief,subject:'只给选中房屋换材质',count:0}
  const change={action:'edit',target:'selection',tiles:'bronze'}
  const bad={summary:'额外移动',actions:[{...change,dx:1}]}
  const ok={summary:'换屋顶',actions:[change]}
  const result=await suggest(results(edit,bad,ok),site,selected,'换屋顶',[style],signal)
  assert.deepEqual(result.instructions,ok)
  const original=session.world,preview=session.propose(result.ops)
  assert.deepEqual(session.world,original)
  const expected=structuredClone(original)
  Object.assign(expected.nodes[0].body,{tiles:'bronze'})
  assert.deepEqual(preview.world,expected)
  session.discard(preview.id)
  assert.deepEqual(session.world,original)
})

test('ambiguous evidence does not narrow the general task, style alone supplies no location or floors',()=>{
  const input=task(empty,add,'建房',[style]),before=structuredClone(input)
  assert.equal(bindBrief(input,parseBrief({...brief,count:2}),'add',true),undefined)
  assert.equal(bindBrief(input,parseBrief({...brief,subject:'其他'}),'add',true),undefined)
  assert.deepEqual(input,before)
  bindBrief(input,parseBrief(brief),'add',false)
  const props=legal(input).items.oneOf[0].properties
  assert.equal(props.at.enum,undefined)
  assert.equal(props.floors.enum,undefined)
})

test('aborting while resolving references never issues a planning request',async()=>{
  const controller=new AbortController()
  let calls=0
  await assert.rejects(suggest(async()=>{
    calls++
    controller.abort()
    return {model:'stub',plan:brief}
  },empty,add,'建房',[view,style],controller.signal),/abort/i)
  assert.equal(calls,1)
})
