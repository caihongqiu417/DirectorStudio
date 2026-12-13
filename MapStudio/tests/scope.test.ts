import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,Session,compile,task,interpret,suggest,type AuthorScope,type Instructions,type Selection} from '../sdk/index.js'

const session=new Session({...blank(),nodes:[
  {id:'a',name:'门',body:{kind:'building'}},{id:'b',name:'门',body:{kind:'building'},position:[20,0,0]},
]})
const site=compile(session.world)
const selected={ids:['a']}
function verbs(scope:AuthorScope,selection:Selection=selected){
  const data=task(site,{selection,scope},'改一改')
  const properties=data.schema.properties as Record<string,any>
  assert.ok(!properties.title&&!properties.story)
  return properties.actions.items.oneOf.map((c:any)=>c.properties.action.const).sort()
}
test('scope restricts model choices and user strokes only narrow them further',()=>{
  assert.deepEqual(verbs('weather'),['sky'])
  assert.deepEqual(verbs('ground'),['brush','coast','land','sea'])
  assert.deepEqual(verbs('add'),['approach','build','connections','light','parallel','path','place','plant','scatter','shape','straight'])
  assert.deepEqual(verbs('selected'),['edit'])
  const circle:Selection={ids:[],stroke:{tool:'loop',radius:2,points:[[3,2],[5,7],[6,2]]}}
  assert.deepEqual(verbs('ground',circle),['brush'])
  assert.throws(()=>verbs('weather',circle))
  assert.throws(()=>verbs('selected',circle))
})
const plan=(actions:Instructions['actions'])=>({summary:'预览',actions})
test('scope rejects a mixed or untrusted provider reply as one unit before planning',()=>{
  const context={selection:selected,scope:'weather' as const}
  const daylight=plan([{action:'sky',hour:9}])
  assert.throws(()=>interpret(site,{...daylight,title:'别的工程'},context),/超出/)
  assert.throws(()=>interpret(site,plan([...daylight.actions,{action:'remove',target:'selection'}]),context),/超出/)
  assert.throws(()=>interpret(site,plan([{action:'edit',target:'门',width:8}]),{...context,scope:'selected'}),/超出/)
  assert.equal(session.preview,undefined)
  assert.equal(session.revision,0)
})
test('only the selected ID changes, including when the names are the same',()=>{
  const context={selection:selected,scope:'selected' as const}
  const ops=interpret(site,plan([{action:'edit',target:'selection',width:13}]),context)
  const p=session.propose(ops,'调整宽度')
  assert.deepEqual(p.diff,{added:[],removed:[],modified:['a'],fields:[]})
  session.discard(p.id)
})
test('provider recovery stays scoped on both attempts and records no changes by itself',async()=>{
  const context={scope:'weather' as const,selection:{ids:[]}}
  let calls=0
  const result=await suggest(async input=>{
    calls++
    const choices=(input.schema.properties as any).actions.items.oneOf
    assert.equal(choices.length,1)
    assert.equal(choices[0].properties.action.const,'sky')
    return {model:'probe',plan:calls===1?plan([{action:'land',span:54}]):plan([{action:'sky',hour:7}])}
  },site,context,'清晨',[],new AbortController().signal)
  assert.equal(calls,2)
  assert.deepEqual(result.ops,[{op:'sky',values:{hour:7}}])
  assert.equal(session.revision,0)
})

test('road layout controls constrain the grammar, reject mixed plans and close only explicitly requested circuits',()=>{
  assert.deepEqual(verbs('branches'),['connections'])
  assert.deepEqual(verbs('parallel'),['parallel'])
  assert.deepEqual(verbs('loop'),['path'])
  const selection={ids:[]},context={selection,scope:'loop' as const}
  const loop=plan([{action:'path',name:'路',width:4,use:'road',points:['西北','东北','东南','西南']}])
  const extract=(ctx:typeof context|{selection:Selection})=>{
    const [op]=interpret(site,loop,ctx)
    if(op.op!=='insert'||op.node.body.kind!=='path')throw Error('expected road')
    return op.node.body.points
  }
  assert.deepEqual(extract(context)[0],extract(context).at(-1))
  assert.equal(extract({selection}).length,4)
  assert.throws(()=>interpret(site,loop,{selection,scope:'parallel'}),/超出/)
  assert.throws(()=>interpret(site,plan([...loop.actions,...loop.actions]),context),/一组/)
  assert.throws(()=>interpret(site,plan([{action:'path',name:'路',width:4,use:'road',points:['东','中心','西']}]),context),/围出面积/)
})

test('an optional road count travels with exactly one request and is checked independently of model output',()=>{
  const context={scope:'branches' as const,selection:{ids:[]},roadCount:3}
  const ops=task(site,context,'从南往北分开走')
  const via=(ops.schema.properties as any).actions.items.oneOf[0].properties.via
  assert.equal(via.minItems,3)
  assert.equal(via.maxItems,3)
  const two=plan([{action:'connections',from:'南',to:'北',via:['西','东'],name:'路',width:4}])
  assert.throws(()=>interpret(site,two,context),/要求 3 条/)
  assert.equal(interpret(site,two,{...context,roadCount:2}).length,2)
  assert.throws(()=>task(site,{...context,roadCount:3.5},'铺路'),/整数/)
  assert.throws(()=>task(site,{...context,scope:'weather'},'晴天'),/条数/)
})
test('a missing door frame goes back to the model before presenting the proposal',async()=>{
  let calls=0
  const out=await suggest(async input=>({model:'probe',plan:(input.schema.properties as any).route
    ?{route:'其他',objects:'其他',count:0,travel:'未知',side:'未知',quote:''}
    :plan([{action:'build',at:'北',width:12,depth:8,floors:1,roof:'flat',frame:calls++?'arch':'ruin',entry:'through',wall:'stone',name:'房屋'}])}),
    site,{selection:{ids:[]},scope:'add'},'一间前后相通的房子',[],new AbortController().signal)
  assert.equal(calls,2)
  assert.equal(out.ops.length,1)
  assert.equal(session.revision,0)
})

test('one inked planting shares a layer and an explicit variety count, without guessing from a range or a negation',async()=>{
  const selection:Selection={ids:[],stroke:{tool:'loop',radius:1,points:[[-14,-15],[-4,-16],[-7,-6]]}}
  const context={selection,scope:'plant' as const}
  const req=(s:string)=>(task(site,context,s).schema.properties as any).actions.items.oneOf[0].properties.assets
  for(const [s,k] of [['圈内混种，总共两种。',2],['只选一种',1],['只用12个品种',12]] as const){
    assert.equal(req(s).minItems,k)
    assert.equal(req(s).maxItems,k)
  }
  for(const s of ['不要只选一种','只用一到三种','只种一片','树下有两种颜色，随便搭配'])assert.equal(req(s).maxItems,undefined)
  const generate=(assets:string[])=>async()=>({model:'test',plan:{summary:'试种',actions:[{action:'plant',assets,name:'种植区',abundance:null,clump:null}]}})
  const plan=await suggest(generate(['poppy','oxeye']),site,context,'只选两种',[],new AbortController().signal)
  assert.equal(plan.ops.length,1)
  await assert.rejects(suggest(generate(['poppy','绯红虞美人']),site,context,'只选两种',[],new AbortController().signal))
  assert.deepEqual(verbs('plant',selection),['plant'])
})
