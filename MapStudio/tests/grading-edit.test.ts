import assert from 'node:assert/strict'
import {test} from 'node:test'
import {roadImpact} from '../sdk/road-impact.js'
import {blank,Session,RoadGradeAlternative,readWorld,compile,suggest,interpret,task,type Action,type World,type NewNode} from '../sdk/index.js'
import {reviewFacts} from '../app/review.js'

const hill:NewNode={id:'bank',name:'坡面',body:{kind:'patch',mode:'raise',amount:2,fade:2,
  area:[[-6,-6],[6,-6],[6,6],[-6,6]]}}
const path:NewNode={id:'r',name:'小路',body:{kind:'path',use:'road',points:[[0,-13],[0,13]],width:4}}
const post:NewNode={id:'p',name:'柱',position:[1,0,0],body:{kind:'shape'}}
const selection={ids:['r']}
const context={selection,scope:'selected' as const}
const example=(...nodes:NewNode[])=>new Session({...blank(),terrain:{span:36,form:'plane'},nodes:[hill,path,...nodes]})
const grade=(s:Session,v=10)=>{
  const ops=interpret(compile(s.world),{summary:'预览坡度',actions:[{action:'edit',target:'selection',gradePercent:v}]},context)
  return s.propose(ops)
}
const at=(w:World)=>compile(w).ground.height([0,0])
const road=(w:World)=>{
  const body=w.nodes.find(n=>n.id==='r')!.body
  if(body.kind!=='path')throw Error()
  return body
}
test('one field drives surface, edge, support and review without mutating a neighbouring source node',()=>{
  const session=example(post)
  const before=session.world
  assert.equal(at(before),2)
  assert.ok(!('gradeLimit' in road(before)))
  const first=grade(session)
  const next=compile(first.world)
  assert.equal(road(first.world).gradeLimit,.10)
  assert.deepEqual({...road(first.world),gradeLimit:undefined},{...road(before),gradeLimit:undefined})
  assert.deepEqual(first.diff.modified,['r'])
  assert.equal(session.world,before)
  assert.ok(next.ground.height([0,0])<1.31)
  const roadY=next.ground.height([0,0])+.055
  assert.ok(Math.abs(next.ground.floor([0,0])-roadY)<1e-6)
  assert.ok(Math.abs(next.ground.floor([2,0])-roadY-.13)<1e-6)
  assert.ok(next.byId.get('p')!.position[1]<1.31)
  assert.deepEqual(first.world.nodes[2],before.nodes[2])
  const facts=reviewFacts(before,first)
  assert.match(facts.join(),/上限 10%/)
  assert.match(facts.join(),/柱.*降低/)
  assert.deepEqual(reviewFacts(before,first,compile(before).ground),facts)
  session.discard(first.id)
  assert.equal(at(session.world),2)
  const saved=session.approve(grade(session).id)
  assert.deepEqual(readWorld(JSON.parse(JSON.stringify(saved))),saved)
  assert.equal(at(saved),at(first.world))
  const pending=session.undo()
  assert.equal(session.world,saved)
  assert.equal(at(pending.world),2)
  assert.match(reviewFacts(saved,pending).join(),/不再整平/)
  session.approve(pending.id)
  session.approve(session.redo().id)
  assert.deepEqual(session.world,saved)
  const restored=grade(session,0)
  assert.deepEqual(restored.world,before)
  session.discard(restored.id)
  assert.deepEqual(saved,session.world)
})

test('locked effects and impossible limits fail before staging, even with raw SDK operations',()=>{
  const s=example({...post,locked:true})
  assert.throws(()=>grade(s),/已锁定.*柱/)
  assert.equal(s.preview,undefined)
  assert.equal(s.revision,0)
  assert.equal(at(s.world),2)
  const absolute=example({...post,locked:true,snap:'absolute'})
  assert.equal(compile(grade(absolute).world).byId.get('p')!.position[1],0)
  const sessions=example()
  const n=sessions.world.nodes[1]
  const invalid={...n,body:{...road(sessions.world),gradeLimit:.05,height:2}}
  const prior=grade(sessions)
  assert.throws(()=>sessions.propose([{op:'replace',node:invalid}]),/贴地/)
  assert.equal(sessions.preview,prior)
  for(const patch of [{use:'bridge'},{use:'river'},{height:1},{gradeLimit:.01},{gradeLimit:1.1}]){
    assert.throws(()=>readWorld({...s.world,nodes:[{...n,body:{...road(s.world),gradeLimit:.18,...patch}}]}))
  }
  for(const patch of [{position:[0,1,0]},{rotation:[5,0,0]},{snap:'absolute'}]){
    assert.throws(()=>readWorld({...s.world,nodes:[{...n,...patch,body:{...road(s.world),gradeLimit:.18}}]}),/贴地/)
  }
  const end:NewNode={id:'z',name:'高台',body:{kind:'patch',mode:'level',amount:5,fade:1,area:[[-8,9],[8,9],[8,17],[-8,17]]}}
  const fixed=example(end)
  assert.throws(()=>grade(fixed,5))
  assert.equal(fixed.revision,0)
  assert.equal(fixed.preview,undefined)
})

test('single, parallel, connection and ink actions store a ratio per independent road',()=>{
  const common={name:'街',width:3,gradePercent:23}
  const plans:Action[]=[
    {...common,action:'path',points:['东','西'],use:'road'},
    {...common,action:'straight',from:'北',side:'中心'},
    {...common,action:'parallel',axis:'西到东',count:2,spacing:20},
    {...common,action:'connections',from:'东',to:'西',via:['北','南']},
  ]
  for(const a of plans){
    const s=new Session({...blank(),terrain:{span:96,form:'plane'}})
    const draft=s.propose(interpret(compile(s.world),{summary:'修路',actions:[a]}))
    const g=compile(draft.world).ground
    assert.equal(g.roadbeds!.reports.size,draft.world.nodes.length)
    for(const deck of g.decks)assert.equal(deck.route.gradeLimit,.23)
    s.discard(draft.id)
  }
  const s=example()
  const p=s.propose(interpret(compile(s.world),{summary:'沿笔迹',actions:[{...common,action:'path',use:'road'}]},
    {selection:{ids:[],stroke:{points:[[-13,8],[13,8]],radius:1.5,tool:'line'}}}))
  const n=p.world.nodes.at(-1)!
  assert.ok(n.body.kind==='path'&&n.body.gradeLimit===.23)
  assert.deepEqual(n.body.points,[[-13,8],[13,8]])
})

test('AI cannot cancel a grade that is already absent, or apply it to a non-road',async()=>{
  const s=example(post),site=compile(s.world)
  const schema=(id:string)=>(task(site,{...context,selection:{ids:[id]}},'修改').schema.properties as any)
    .actions.items.oneOf.find((v:any)=>v.properties.action.const==='edit').properties
  assert.ok(schema('r').gradePercent)
  assert.ok(!schema('p').gradePercent)
  let calls=0
  const ai=await suggest(async()=>({model:'test',plan:{summary:'整平',actions:[
    {action:'edit',target:'selection',gradePercent:calls++?18:0},
  ]}}),site,context,'把坡放缓',[],new AbortController().signal)
  assert.equal(calls,2)
  const p=s.propose(ai.ops)
  assert.equal(road(p.world).gradeLimit,.18)
  s.discard(p.id)
  assert.equal(s.revision,0)
  assert.throws(()=>interpret(site,ai.instructions,{...context,selection:{ids:['p']}}),/普通道路/)
})

test('alternative is validated for all stations, never staged automatically or applicable after revision change',()=>{
  const end:NewNode={id:'z',name:'高台',body:{kind:'patch',mode:'level',amount:5,fade:1,area:[[-8,9],[8,9],[8,17],[-8,17]]}}
  const s=example(end)
  const before=s.world
  const prior=s.propose([{op:'info',values:{title:'备选名'}}])
  const fail=()=>{try{grade(s,5)}catch(e){return e}}
  const option=fail()
  assert.ok(option instanceof RoadGradeAlternative)
  assert.equal(option.percent,20) // rise 5 m in 26 m, rounded up
  assert.equal(s.preview,prior)
  assert.equal(s.world,before)
  assert.throws(()=>grade(s,19))
  const p=s.propose([option.op],'按建议预览',option.base)
  assert.equal(road(p.world).gradeLimit,.2)
  assert.equal(s.world,before)
  s.discard(p.id)
  assert.equal(s.revision,0)
  assert.throws(()=>s.propose([{op:'info',values:{title:'同时更名'}},
    {op:'replace',node:{...before.nodes[1],body:{...road(before),gradeLimit:.04}}}]),e=>!(e instanceof RoadGradeAlternative))
  s.approve(s.propose([{op:'info',values:{title:'新名称'}}]).id)
  assert.throws(()=>s.propose([option.op],'过期',option.base),/工程已变化/)
  // No retry should be offered if the full transaction would still fail.
  assert.throws(()=>grade(example(end,{...post,locked:true}),5),e=>!(e instanceof RoadGradeAlternative))
  if(end.body.kind!=='patch')throw Error()
  const impossible=example({...end,body:{...end.body,amount:33}})
  assert.throws(()=>grade(impossible,5),e=>e instanceof Error&&/限坡/.test(e.message)&&!(e instanceof RoadGradeAlternative))
})

test('moving a prop or changing weather on an already graded map is not an earthwork effect',()=>{
  const s=example(post)
  const world=s.approve(grade(s).id)
  for(const op of [
    {op:'replace' as const,node:{...world.nodes[2],position:[8,1,0] as [number,number,number]}},
    {op:'sky' as const,values:{hour:19}},
    {op:'info' as const,values:{title:'晚风'}},
  ]){
    const p=s.propose([op])
    assert.equal(roadImpact(world,p.world),undefined)
    assert.doesNotMatch(reviewFacts(world,p).join(),/整平后|随地面升降/)
    s.discard(p.id)
  }
})
