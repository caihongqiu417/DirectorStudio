import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Session,blank,compile,patternSample,planPattern,horizontal,nodeSchema,walk,
  type PatternInput,type PatternPiece,type Stroke,type World} from '../sdk/index.js'
import {PatternDraft} from '../app/pattern-draft.js'
import {switchDraft} from '../app/drafts.js'

const line:Stroke={tool:'line',radius:2,points:[[-16,-6],[-8,-6],[0,-6],[24,-6]]}
const ring:Stroke={tool:'loop',radius:4,points:[[-9,0],[0,9],[9,0],[0,-9]]}
const piece=(asset:string):PatternPiece=>({name:asset,body:{kind:'prop',asset,solid:true}})
const plain:PatternInput={id:'myrow',count:6,pieces:[piece('bench'),piece('barrel')],facing:'left',stroke:line}
const props=(w:World)=>w.nodes.map(n=>n.body.kind==='prop'?n.body.asset:'')
const empty=()=>new Session(blank('手绘',347,'paper'))

test('弯折或拉长线按原地形落脚，不造道路，确认后才写成独立件',()=>{
  const s=empty()
  s.approve(s.propose([{op:'terrain',values:{form:'hills',relief:3}}]).id)
  const site=compile(s.world),p=planPattern(site,plain)
  assert.equal(p.pitch,8)
  const preview=s.propose(p.ops)
  assert.equal(s.world.nodes.length,0)
  assert.deepEqual(props(preview.world),['bench','barrel','bench','barrel','bench','barrel'])
  const next=compile(s.approve(preview.id))
  assert.equal(next.ground.roads.size,0)
  for(const [i,n] of next.objects.entries()){
    assert.equal(n.position[0],-16+i*8)
    assert.equal(n.position[2],-6)
    assert.equal(n.position[1],site.ground.height(horizontal(n.position)))
  }
  const first=s.world.nodes[0],others=s.world.nodes.slice(1)
  s.approve(s.propose([{op:'replace',node:{...first,tint:'#ffcc33'}}]).id)
  assert.deepEqual(s.world.nodes.slice(1),others)
})
test('闭环重画按件保留颜色和比例，随机变化可复现，单件取样不继承所有权',()=>{
  const n=nodeSchema.parse({id:'host',name:'自己的牌',group:'old',note:'不要复制',locked:true,rest:'parent',
    body:{kind:'shape',shape:'box',width:.3,depth:.7,height:2},rotation:[0,30,0],scale:[2,1,1],tint:'#ffcc00'})
  const site=compile(empty().world)
  const input:PatternInput={...plain,count:4,pieces:[patternSample(n)],stroke:ring,facing:'inward'}
  const p=planPattern(site,input)
  assert.equal(p.nodes.length,4)
  for(const node of p.nodes){
    assert.equal(node.tint,n.tint)
    assert.deepEqual(node.scale,n.scale)
    assert.ok(!node.note&&!node.locked&&!node.group&&!node.rest)
  }
  const a=planPattern(site,{...input,variation:.16,seed:1})
  const b=planPattern(site,{...input,variation:.16,seed:2})
  assert.deepEqual(planPattern(site,{...input,variation:.16,seed:1}),a)
  assert.deepEqual(a.nodes.map(n=>n.id),b.nodes.map(n=>n.id))
  assert.notDeepEqual(a.nodes.map(n=>n.scale),b.nodes.map(n=>n.scale))
  assert.deepEqual(a.nodes.map(n=>n.position),b.nodes.map(n=>n.position))
})
test('标记重叠，不吞件、不挤到线外，旋转后按角点约束边界',()=>{
  const site=compile(empty().world)
  const input:PatternInput={...plain,stroke:{...line,points:[[0,0],[1,0]]}}
  const p=planPattern(site,input)
  assert.ok(p.notes.some(note=>note.includes('重叠')))
  assert.equal(p.nodes.length,6)
  assert.ok(p.nodes.every(n=>n.position[2]===0))
  assert.throws(()=>planPattern(site,{...input,stroke:{...line,points:[[0,0],[59.99,0]]}}),/地图/)
  assert.throws(()=>planPattern(site,{...input,stroke:{...line,surface:{ids:[],samples:[]}}}),/地面/)
  assert.throws(()=>planPattern(site,{...input,pieces:[piece('missing')]}),/找不到/)
})
test('方块串可用作踏步，抬高离地、独立着色和踩踏规则仍由原 SDK 解释',()=>{
  const s=empty()
  const p=planPattern(compile(s.world),{...plain,pieces:[{name:'踏石',body:{
    kind:'shape',shape:'box',width:1,depth:2,height:.18,walkable:true}}],count:7,
    facing:'fixed',stroke:{...line,points:[[-3,0],[3,0]]}})
  assert.deepEqual(p.notes,[])
  const site=compile(s.approve(s.propose(p.ops).id))
  assert.ok(Math.abs(walk(site,[-5,0,0],5,0)[1]-.18)<1e-5)
})
test('换件、调整总数、渲染失败与放弃都保留同一份已确认场景',async()=>{
  const s=empty(),source=s.world,d=new PatternDraft(s,compile(s.world),line,'')
  const one=d.propose(d.next(piece('oak'))),p=s.propose(one.plan.ops)
  d.accept(one.input,one.plan,p.id)
  d.slot=1
  const two=d.propose(d.next(piece('bench')))
  assert.deepEqual(two.plan.nodes.map(n=>n.id),one.plan.nodes.map(n=>n.id))
  let fail=true
  await assert.rejects(switchDraft(s,p,one.plan.ops,two.plan.ops,two.title,async()=>{
    if(fail){fail=false;throw Error('读取失败')}
  },next=>{d.token=next.id}),/读取失败/)
  assert.ok(d.live(s))
  assert.deepEqual(props(s.preview!.world),Array(5).fill('oak'))
  assert.throws(()=>s.approve(p.id))
  await switchDraft(s,s.preview!,one.plan.ops,two.plan.ops,two.title,async()=>{},next=>{d.token=next.id})
  assert.equal(s.world,source)
  assert.deepEqual(props(s.preview!.world),['oak','bench','oak','bench','oak'])
  s.discard(s.preview!.id)
  assert.ok(!d.live(s))
  assert.equal(s.world,source)
})

test('新数量要试摆，切换朝向不能悄悄丢掉数字，也不能确认未显示的数量',()=>{
  const s=empty(),d=new PatternDraft(s,compile(s.world),line,'')
  const draft=d.propose(d.next(piece('bench')))
  d.accept(draft.input,draft.plan,s.propose(draft.plan.ops).id)
  d.amount='12'
  assert.ok(d.pendingCount&&d.countAllowed)
  assert.throws(()=>d.propose({facing:'right'}),/试摆/)
  assert.equal(s.preview!.world.nodes.length,5)
  assert.equal(s.world.nodes.length,0)
  const next=d.propose({count:12})
  d.accept(next.input,next.plan,s.propose(next.plan.ops).id)
  assert.equal(s.preview!.world.nodes.length,12)
  assert.equal(d.pendingCount,false)
  for(const invalid of ['','1','130','3.2']){
    d.amount=invalid
    assert.ok(d.pendingCount&&!d.countAllowed)
  }
})
test('沿线新房改变已有落脚高度时提示，锁定后阻止，地面与路面分开提示',()=>{
  const base=blank('现有山坡',347,'site')
  const proposal:PatternInput={...plain,pieces:[{name:'小楼',body:{kind:'building'}}],count:2,
    stroke:{...line,points:[[0,0],[12,0]]}}
  for(const locked of [false,true]){
    const session=new Session({...base,terrain:{...base.terrain,form:'hills',relief:6},
      nodes:[{id:'pot',name:'陶壶',position:[2.9,0,0],locked,body:{kind:'prop',asset:'jar'}}]})
    const plan=()=>planPattern(compile(session.world),proposal)
    if(locked)assert.throws(plan,/锁定.*陶壶/)
    else assert.match(plan().notes.join(),/陶壶.*位置/)
  }
  const road=new Session({...base,nodes:[{id:'path',name:'小径',body:{kind:'path',use:'road',points:[[-2,0],[14,0]]}}]})
  assert.match(planPattern(compile(road.world),{...proposal,pieces:[piece('jar')]}).notes.join(),/路面/)
})
