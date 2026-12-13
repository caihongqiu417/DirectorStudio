import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Session,blank,compile,interpret,task,type Action,type IntentContext} from '../sdk/index.js'
import {reviewFacts} from '../app/review.js'

const road={action:'straight',from:'北',side:'西',width:3,name:'街',surface:'stone'} as const
const ctx:IntentContext={scope:'add',selection:{ids:[]},siteRoads:true}
const draft=(span:number,a:Action,context:IntentContext=ctx)=>{
  const s=new Session({...blank(),terrain:{span}})
  return s.propose(interpret(compile(s.world),{summary:'预览',actions:[a]},context)).world
}
test('an axis crossing stays on the assigned side and preserves start direction at each scale',()=>{
  for(const span of [20,72,339,1536])for(const from of ['北','南','东','西'] as const){
    const axis=from==='南'||from==='北'?1:0
    const sides=axis?['西','东','中心'] as const:['北','南','中心'] as const
    for(const side of sides){
      const world=draft(span,{...road,from,side})
      const b=world.nodes[0].body
      if(b.kind!=='path')throw Error('没有道路')
      const [a,c]=b.points
      const dir=from==='南'||from==='东'?-1:1
      assert.equal(b.width,3)
      assert.equal(b.surface,'stone')
      assert.ok(Math.abs((c[axis]-a[axis])*dir-(span-3))<1e-6)
      const target=side==='中心'?0:side===sides[0]?-span/4:span/4
      assert.ok(b.points.every(p=>Math.abs(p[1-axis]-target)<1e-6))
    }
  }
})
test('contradictory side, impossible width, water, and hand-drawn routes keep author intent explicit',()=>{
  assert.throws(()=>draft(72,{...road,side:'北'}),/垂直/)
  assert.throws(()=>draft(20,{...road,width:11}),/放不下/)
  const selection={ids:[],stroke:{tool:'line' as const,points:[[0,0],[1,1]] as [number,number][],radius:.6}}
  assert.throws(()=>draft(20,road,{...ctx,selection}),/笔迹/)
  const world=new Session({...blank(),terrain:{span:80,water:.1}})
  const site=compile(world.world)
  assert.throws(()=>interpret(site,{summary:'横穿',actions:[road]},ctx),/半区/)
  assert.equal(world.preview,undefined)
  const schema=task(site,{...ctx,selection},'沿线画路').schema
  assert.doesNotMatch(JSON.stringify(schema),/"straight"/)
})
test('weather-only text task carries current sky without unrelated models or object names',()=>{
  const session=new Session({...blank(),nodes:[{id:'a',name:'地下仓库',body:{kind:'building'}}]})
  const t=task(compile(session.world),{scope:'weather',selection:{ids:[]}},'雨后的空气')
  assert.equal((t.schema.properties as any).actions.maxItems,1)
  const prompt=JSON.stringify(t.messages)
  assert.match(prompt,/wet/)
  assert.doesNotMatch(prompt,/地下仓库|模型库/)
})
test('the player sees the actual quadrant, material, and affected slot when comparing',()=>{
  const s=new Session(blank())
  const p=s.propose([{op:'insert',node:{id:'b',name:'钟楼',position:[-7,0,5],body:{kind:'building',wall:'brick',floors:5}}}])
  assert.match(reviewFacts(s.world,p).join(),/西南侧，红砖外墙，5 层/)
  const [b]=s.approve(p.id).nodes
  if(b.body.kind!=='building')throw Error()
  const q=s.propose([{op:'replace',node:{...b,body:{...b.body,wall:'metal'}}}])
  assert.deepEqual(reviewFacts(s.world,q),['钟楼 外墙 红砖 → 金属板'])
  s.discard(q.id)
})

test('an inferred straight strip is checked independently of the provider, other cases keep general choices',async()=>{
  const {suggest}=await import('../sdk/index.js')
  const site=compile(blank())
  const controller=new AbortController()
  for(const kind of ['直路','连接物件','弯路','多条','其他']){
    let calls=0
    const result=await suggest(async t=>{
      if(!calls++)return {model:'test',plan:{travel:'北到南',side:'西',route:kind,objects:'无',count:0,quote:'从北向南'}}
      const schema=(t.schema.properties as any).actions
      assert.equal(schema.items.oneOf.length===1,kind==='直路')
      return {model:'test',plan:{summary:'沿路',actions:[{...road,side:calls===2?'东':'西'}]}}
    },site,ctx,'在西侧从北向南修路',[],controller.signal)
    assert.equal(calls,kind==='直路'?3:2)
    assert.equal(result.ops.length,1)
  }
})
test('null means unchanged only for known weather fields, calm or dry is an explicit zero',async()=>{
  const {suggest}=await import('../sdk/index.js')
  const session=new Session({...blank(),sky:{hour:18,wind:.4,wet:.7}})
  const site=compile(session.world),context:IntentContext={scope:'weather',selection:{ids:[]}}
  const provider=(extra:object)=>async()=>({model:'test',plan:{summary:'风停了',actions:[
    {action:'sky',hour:null,wind:0,wet:null,...extra}
  ]}})
  const signal=new AbortController().signal
  const result=await suggest(provider({}),site,context,'停风',[],signal)
  assert.deepEqual(result.ops,[{op:'sky',values:{wind:0}}])
  assert.deepEqual(session.propose(result.ops).world.sky,{...session.world.sky,wind:0})
  await assert.rejects(suggest(provider({stray:null}),site,context,'停风',[],signal))
})

test('a blocked crossing slides only sideways within the requested half and cannot jump to the dry opposite half',()=>{
  for(const sign of [-1,1])for(const axis of [0,1]){
    const xy=(x:number,z:number)=>axis?[z,sign*x]:[sign*x,z]
    const base={...blank(),terrain:{span:80}}
    const line={...road,from:axis?'东' as const:'南' as const,
      side:axis?(sign>0?'南' as const:'北' as const):(sign>0?'东' as const:'西' as const)}
    const site=(lo:number,hi:number)=>compile(new Session({...base,nodes:[
      {id:'pond',name:'池塘',body:{kind:'patch',mode:'water',area:[xy(lo,-10),xy(hi,-10),xy(hi,10),xy(lo,10)]}}
    ]}).world)
    const plan={summary:'保持方向和半区',actions:[line]}
    const [op]=interpret(site(16,24),plan,ctx)
    if(op.op!=='insert'||op.node.body.kind!=='path')throw Error()
    const [a,b]=op.node.body.points
    assert.equal(a[axis],b[axis])
    assert.equal(a[1-axis],38.5)
    assert.equal(b[1-axis],-38.5)
    assert.ok(a[axis]*sign>=1.5&&Math.abs(a[axis]*sign-20)>5.49)
    assert.throws(()=>interpret(site(0,40),plan,ctx),/半区/)
  }
})

test('sub-micron rounding at a pinned map edge never removes lateral dry candidates',()=>{
  for(const span of [120,167])for(const width of [3,6,10,15]){
    const x=-span/4
    const s=new Session({...blank(),terrain:{span},nodes:[
      {id:'lake',name:'水面',body:{kind:'patch',mode:'water',area:[[x-3,-5],[x+3,-5],[x+3,5],[x-3,5]]}}
    ]})
    const [op]=interpret(compile(s.world),{summary:'避水',actions:[{...road,width}]},ctx)
    if(op.op!=='insert'||op.node.body.kind!=='path')throw Error()
    const [a,b]=op.node.body.points
    assert.ok(Math.abs(b[1]-a[1]-(span-width))<1e-7)
    assert.ok(Math.abs(a[0]-x)>=3+width/2)
    assert.equal(a[0],b[0])
  }
})

test('a quoted bearing and a row of buildings constrain emitted actions together',async()=>{
  const {suggest}=await import('../sdk/index.js')
  const s=new Session(blank())
  const evidence={route:'直路',quote:'自东向西',side:'南',travel:'东到西',objects:'同类路旁建筑',count:3}
  const line={...road,from:'东',side:'南'}
  const house={action:'build',name:'候车亭',width:5,depth:4,floors:1,frame:'beam',
    roof:'hip',wall:'plaster',entry:'front',along:line.name,count:3}
  let calls=0
  const out=await suggest(async input=>{
    if(!calls++)return {model:'test',plan:evidence}
    const schema=(input.schema.properties as any).actions
    assert.equal(schema.minItems,2)
    assert.equal(schema.maxItems,2)
    const b=schema.items.oneOf.find((v:any)=>v.properties.action.const==='build')
    assert.ok(b.required.includes('along')&&!b.required.includes('at'))
    return {model:'test',plan:{summary:'铺路',actions:[line,{...house,count:calls===2?1:3}]}}
  },compile(s.world),ctx,'在南侧自东向西铺路，路边建三座候车亭',[],new AbortController().signal)
  assert.equal(calls,3)
  const preview=s.propose(out.ops)
  const buildings=preview.world.nodes.filter(n=>n.body.kind==='building')
  assert.equal(buildings.length,3)
  const route=preview.world.nodes.find(n=>n.body.kind==='path')!
  assert.ok(buildings.every(b=>b.anchor?.path===route.id))
  s.discard(preview.id)
  assert.equal(s.world.nodes.length,0)
})

test('an unspecified roadside lot can face inward at a rim without moving the road or shrinking the building',()=>{
  for(const scale of [1,1.5])for(const axis of [0,1]){
    const span=60*scale
    const street:Action={action:'path',name:'临街',use:'road',width:3*scale,
      points:axis?[[95,10],[95,90]]:[[10,5],[90,5]]}
    const house:Action={action:'build',name:'小楼',along:'临街',width:7*scale,depth:6*scale,
      frame:'beam',floors:1,wall:'wood',entry:'front',roof:'flat'}
    const session=new Session({...blank(),terrain:{span,form:'plane'}})
    const plan=(side?:'left'|'right',siteRoads=true)=>interpret(compile(session.world),
      {summary:'一座楼',actions:[street,{...house,side}]},{...ctx,siteRoads})
    assert.throws(()=>plan('right'),/沿线位置/)
    assert.throws(()=>plan(undefined,false),/沿线位置/)
    for(const side of [undefined,'left'] as const){
      const draft=session.propose(plan(side))
      const result=compile(draft.world)
      const b=result.objects.find(n=>n.body.kind==='building')!
      assert.ok(b.anchor&&b.anchor.side<0)
      assert.equal(b.anchor.t,.5)
      assert.ok(b.body.kind==='building'&&b.body.width===7*scale&&b.body.depth===6*scale)
      assert.deepEqual(b.scale,[1,1,1])
      assert.equal(result.ground.decks.length,1)
      assert.ok(Math.abs(result.ground.decks[0].curve.length-.8*span)<1e-7)
      session.discard(draft.id)
    }
  }
})
