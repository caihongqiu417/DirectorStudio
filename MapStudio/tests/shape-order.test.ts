import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,Session,compile,interpret,nodeSchema,observe,suggest,type Reference} from '../sdk/index.js'
import {visualPick} from '../sdk/photo-order.js'
import {repick,editableRow} from '../app/row-review.js'

const hit=(id:string,score:number,variant=0)=>({id,score,variant})
const ref:Reference={board:{id:'q',name:'参考',role:'view',angle:''},image:'data:image/png;base64,AA=='}
const source={...blank(),nodes:[nodeSchema.parse({name:'展示架',id:'stand',rotation:[0,127,0],body:{kind:'prop',asset:'desk'}})]}
const context={selection:{ids:['stand']},scope:'arrange' as const}
const signal=new AbortController().signal
const objects=[
  {name:'水壶',appearance:'浅色',bbox_2d:[650,140,904,492]},
  {name:'容器',appearance:'有图案',bbox_2d:[5,200,215,670]},
]
const view=()=>observe(async()=>({model:'fixture',plan:{objects}}),ref,signal,'arrange')

test('visual evidence follows the sorted detection. The raw image is not sent to the text planner',async()=>{
  const a=await view()
  assert.deepEqual(a.boxes,objects.toReversed().map(v=>v.bbox_2d))
  assert.equal(a.image,'')
  a.matches=[[hit('books',.85,17),hit('books',.84,7),hit('vase',.44)],[hit('lamp',.39),hit('vase',.38)]]
  const s=new Session(source)
  const out=await suggest(async t=>{
    assert.ok(!JSON.stringify(t).includes('base64'))
    const choices=(t.schema.properties as any).matches.properties
    assert.deepEqual(choices['1 容器'].enum,['书册 (books)'])
    assert.deepEqual(choices['2 水壶'].enum,['水壶 (jar)'])
    return {model:'fixture',plan:{mode:'倒序排一行',matches:{'2 水壶':'水壶 (jar)','1 容器':'书册 (books)'}}}
  },compile(s.world),context,'倒过来排',[a],signal)
  const p=s.propose(out.ops)
  const row=editableRow(p,out.instructions)!
  assert.deepEqual(row.nodes.map(n=>n.body.kind==='prop'&&[n.body.asset,n.body.variant??0]),[['jar',0],['books',17]])
  assert.equal(s.world.nodes.length,1)
  const swap=repick(s.world,p,out.instructions,1,'bag',1)
  const q=s.propose(swap.next)
  assert.throws(()=>s.approve(p.id),/过期/)
  const updated=editableRow(q,out.instructions)!
  assert.deepEqual(updated.nodes.map(n=>n.id),row.nodes.map(n=>n.id))
  const b=updated.nodes.at(-1)!.body
  assert.ok(b.kind==='prop'&&b.asset==='bag'&&b.variant===1)
  assert.throws(()=>repick(s.world,q,out.instructions,0,'bag',90),/款式/)
  assert.throws(()=>repick(s.world,q,out.instructions,0,'sofa',0),/放不稳|空间/)
  assert.equal(s.preview,q)
  s.discard(q.id)
  assert.equal(s.world.nodes.length,1)
  assert.equal(s.canUndo,false)
  const restore=s.propose(swap.restore)
  assert.deepEqual(restore.world,p.world)
  assert.equal(s.approve(restore.id).nodes.length,3)
  assert.equal(s.approve(s.undo().id).nodes.length,1)
})

test('weak evidence, a missing competitor and a close different item stay open',()=>{
  assert.equal(visualPick([hit('a',.97)]),undefined)
  assert.equal(visualPick([hit('a',.57),hit('b',.11)]),undefined)
  assert.equal(visualPick([hit('a',.85),hit('b',.83)]),undefined)
  assert.equal(visualPick([hit('a',NaN),hit('b',.83)]),undefined)
  assert.equal(visualPick([hit('a',.65),hit('a',.86,2),hit('c',.49)])?.variant,2)
})
test('another arrangement stays editable, even with a very strong appearance match',async()=>{
  const a=await view()
  a.matches=objects.map(()=>[hit('jar',.93),hit('books',.41)])
  let stage=0
  const s=new Session(source)
  const result=await suggest(async()=>({model:'fixture',plan:++stage===1?{mode:'另作安排',matches:{}}:
    {items:[{side:'中间',object:'bowl',count:1}]}}),compile(s.world),context,'只摆一只碗',[a],signal)
  const p=s.propose(result.ops)
  assert.equal(p.world.nodes.at(-1)?.name,'木碗')
  assert.equal(editableRow(p,result.instructions),undefined)
})
test('unpaired or out-of-range edition numbers are rejected before placement',()=>{
  for(const variants of [[2],[0,90]])assert.throws(()=>interpret(compile(new Session(source).world),
    {summary:'test',actions:[{action:'arrange',target:'selection',assets:['jar','books'],variants,side:'row'}]},context),/款式/)
})
