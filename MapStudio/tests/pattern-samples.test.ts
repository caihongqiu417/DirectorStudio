import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,compile,hash,nodeSchema,Session,type Node,type Stroke} from '../sdk/index.js'
import {visibleVariant} from '../sdk/visible-variant.js'
import {PatternDraft} from '../app/pattern-draft.js'

const line:Stroke={tool:'line',points:[[-18,14],[18,14]],radius:1}
const prop=(id:string,name:string,asset:string,yaw=0,variant?:number)=>nodeSchema.parse({
  id,name,body:{kind:'prop',asset,variant},position:[0,0,-15],rotation:[0,yaw,0],
})
function draft(nodes:Node[]=[]){
  const s=new Session({...blank(),nodes})
  return new PatternDraft(s,compile(s.world),line,'')
}

test('先搜整座场景再分页，同款重命名后仍可按旧名找到，首页留出图库位置',()=>{
  const nodes=[prop('old','最早的摊位','bench'),prop('copy','最近复制的长椅','bench')]
  for(let i=1;i<=25;i++)nodes.push(prop('lamp_'+i,'码头灯 '+i,'lamp',i))
  const d=draft(nodes)
  const first=d.palette([],0)
  assert.equal(first.visible.length,8)
  assert.equal(first.visible.filter(c=>c.label.startsWith('取样')).length,2)
  assert.equal(first.visible.filter(c=>c.label.includes('款')).length,0)
  d.query='最早'
  assert.deepEqual(d.palette([],0).visible.map(c=>c.label),['取样最早的摊位'])
  d.query='码头灯'
  const pages=[0,1,2,3].map(i=>d.palette([],i))
  assert.deepEqual(pages.map(p=>p.more),[true,true,true,false])
  assert.deepEqual(pages.flatMap(p=>p.visible.map(c=>c.p.name)),nodes.slice(2).reverse().map(n=>n.name))
  d.query='不存在的文字'
  assert.equal(d.palette([],0).visible.length,0)
})

test('程序模型取样锁住源编号派生的实际款式，换新编号和微调时不会重抽',()=>{
  const ids=Array.from({length:128},(_,i)=>'source_'+i)
  const trees=[0,1,2].map(k=>prop(ids.find(id=>hash(id)%3===k)!,'枫树','maple'))
  const d=draft(trees),item=d.site.library.get('maple')!
  d.query='枫树'
  const picks=d.palette([],0).visible.filter(c=>c.label.startsWith('取样'))
  assert.equal(picks[0].label,'取样枫树')
  assert.match(picks[0].title,/第 3 款/)
  assert.equal(new Set(picks.map(c=>c.label)).size,3)
  assert.deepEqual(picks.map(c=>c.p.body.kind==='prop'&&c.p.body.variant),[2,1,0])
  assert.equal(visibleVariant(trees[2]),2)
  const prior=d.site.byId.get(trees[2].id)!
  const preview=d.propose(d.next(picks[0].p))
  d.accept(preview.input,preview.plan,'preview')
  for(const n of d.propose({count:9}).plan.nodes){
    assert.equal(visibleVariant(n,item),2)
    assert.equal(n.body.kind==='prop'&&n.body.variant,2)
  }
  assert.equal(prior.body.kind==='prop'&&prior.body.variant,undefined)
})

test('静态集合按实际款数取模，fixed 保留不同原朝向且等价整圈不占格',()=>{
  const d=draft([prop('a','草丛','fern',15,5),prop('b','草丛','fern',105,1),
    prop('c','草丛','fern',375,1),prop('d','草丛','fern',15)])
  const fern=d.site.library.get('fern')!
  assert.equal(visibleVariant(d.site.byId.get('a')!),5)
  assert.equal(visibleVariant(d.site.byId.get('a')!,fern),1)
  assert.equal(visibleVariant(d.site.byId.get('d')!,fern),0)
  d.query='草丛'
  const options=d.palette([],0).visible
  assert.equal(options.length,3)
  assert.equal(options[0].label,'取样草丛')
  assert.match(options[2].title,/第 2 款.*105°/)
  for(const {p} of options){
    const {plan}=d.propose({...d.next(p),facing:'fixed'})
    assert.ok(plan.nodes.every(n=>n.rotation[1]===p.yaw&&n.name==='草丛'))
  }
})

test('搜索后选择具体款式，名称与未试摆数量保持原样',()=>{
  const d=draft()
  d.query='蕨类'
  const results=d.palette([],0).visible
  assert.deepEqual(results.map(c=>c.label),['沿线摆蕨类','沿线摆蕨类 · 第 2 款','沿线摆蕨类 · 第 3 款','沿线摆蕨类 · 第 4 款'])
  const second=results[1].p,change=d.next(second)
  assert.ok(d.propose(change).plan.nodes.every(n=>n.name==='蕨类'&&n.body.kind==='prop'&&n.body.variant===1))
  d.amount='8'
  assert.throws(()=>d.propose(change),/先试摆/)
  d.query='书册'
  const books=[0,1,2].flatMap(page=>d.palette([],page).visible)
  assert.equal(books.length,20)
  assert.equal(books.at(-1)?.label,'沿线摆书册 · 第 20 款')
  assert.equal(d.amount,'8')
  assert.ok(d.pendingCount)
})
