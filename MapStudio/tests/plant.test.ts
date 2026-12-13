import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,bounds,compile,contains,dist,edgeDistance,horizontal,inside,interpret,matchStroke,outline,rect,
  Session,task,type Action,type AuthorScope,type Selection,type Stroke,type World} from '../sdk/index.js'
import {planting} from '../sdk/planting.js'
import {reviewFacts} from '../app/review.js'

const flowers={action:'plant' as const,name:'花带',assets:['poppy','oxeye','coreopsis','salvia']}
const edit={action:'edit' as const,target:'selection'}
const start=()=>new Session(blank('花草复测',99,'map'))
function propose(s:Session,actions:Action[],selection:Selection={ids:[]},scope?:AuthorScope){
  return s.propose(interpret(compile(s.world),{summary:'试种',actions},{selection,scope}))
}
function layer(world:World,index=0){
  const b=world.nodes[index].body
  assert.equal(b.kind,'scatter')
  return b
}
function properties(s:Session,selection:Selection,scope:AuthorScope){
  const request=task(compile(s.world),{scope,selection},'花带')
  const props=request.schema.properties as Record<string,any>
  assert.ok(!props.title&&!props.story)
  const choices=props.actions.items.oneOf
  assert.equal(choices.length,1)
  return choices[0].properties
}
function pair(){
  const s=start()
  s.approve(propose(s,[{...flowers,at:[28,50],radius:6},{...flowers,at:[72,50],radius:5}],{ids:[]},'plant').id)
  return s
}

test('种植范围由地表圈画决定，凹角、曲折笔刷与单击轮廓均保留',()=>{
  const strokes:Stroke[]=[
    {tool:'loop',points:[[-9,-7],[8,-7],[8,-3],[2,-3],[2,6],[-8,6]],radius:1},
    {tool:'brush',points:[[-10,4],[-6,-3],[0,-5],[6,-4],[8,4]],radius:2.4},
    {tool:'brush',points:[[-10,4],[-7,-4],[-4,4],[-1,-4],[1,4],[4,-4]],radius:1.8},
    {tool:'brush',points:[[3,5]],radius:3},
  ]
  for(const stroke of strokes){
    const s=start(),selection={ids:[],stroke},grammar=properties(s,selection,'plant')
    assert.equal(grammar.action.const,'plant')
    assert.ok(!grammar.at&&!grammar.radius&&!grammar.outline)
    const plan=propose(s,[{...flowers,at:[95,95],radius:2,outline:rect([50,50],80)}],selection,'plant')
    const out=compile(plan.world),b=layer(plan.world)
    assert.deepEqual(b.area,outline(stroke))
    assert.ok(out.objects.length>10)
    const old=compile(s.world)
    const facts=reviewFacts(s.world,plan,old.ground,old)
    assert.ok(facts.some(f=>f.includes(flowers.name+' '+out.objects.length+' 丛')))
    for(const n of out.objects){
      assert.equal(n.body.kind,'prop')
      const p=horizontal(n.position),r=out.library.get(n.body.asset)!.radius*n.scale[0]
      assert.ok(contains(stroke,p)&&inside(p,b.area)&&edgeDistance(p,b.area)>=r-1e-8)
    }
    assert.deepEqual(matchStroke(out,stroke),out.objects)
    assert.equal(s.world.nodes.length,0)
    s.discard(plan.id)
    assert.equal(s.revision,0)
  }
})

test('无画笔时图上坐标按百分比、半径按米，素材名称与编号去重，圈画优先级不影响旧散布',()=>{
  const s=start(),selection={ids:[]}
  const plan=propose(s,[{...flowers,at:[75,25],radius:5,assets:['白雏菊','oxeye','poppy']},
    {...flowers,outline:[[10,10],[25,10],[25,25],[10,25]],abundance:.6,clump:5}],selection,'plant')
  const a=layer(plan.world),b=layer(plan.world,1)
  assert.deepEqual(a.assets,['oxeye','poppy'])
  assert.deepEqual(a.grove,{abundance:.82,clump:3})
  assert.ok(a.area.every(p=>Math.abs(dist(p,[30,-30])-5)<1e-8))
  assert.deepEqual(b.area,rect([-39,-39],18))
  assert.deepEqual(b.grove,{abundance:.6,clump:5})
  s.discard(plan.id)
  const old=propose(s,[{action:'scatter',name:'旧树林',assets:['pine'],density:7,spacing:1.2,radius:9}])
  const legacy=layer(old.world)
  assert.equal(legacy.grove,undefined)
  assert.equal(legacy.density,7)
  assert.equal(legacy.spacing,1.2)
  assert.deepEqual(reviewFacts(s.world,old),[])
  s.approve(old.id)
  assert.throws(()=>propose(s,[{...edit,abundance:.2}],{ids:[s.world.nodes[0].id]},'selected'),/整片花草/)
})

test('沿倾斜海岸圈画只种在可用坡面，既有地形不变，确认后可撤销',()=>{
  const s=new Session({...blank(),terrain:{profile:'weathered',span:50,relief:11,bearing:39,form:'shore',water:0}})
  const stroke:Stroke={tool:'loop',points:[[-22,-18],[17,-21],[8,18],[-17,11]],radius:4}
  const before=s.world,p=propose(s,[flowers],{ids:[],stroke},'plant'),out=compile(p.world)
  assert.deepEqual(p.world.terrain,before.terrain)
  assert.ok(out.objects.length>100)
  const y=out.objects.map(n=>n.position[1])
  assert.ok(Math.max(...y)-Math.min(...y)>2)
  for(const n of out.objects){
    const at=horizontal(n.position)
    assert.ok(out.ground.slope(at)<=layer(p.world).maxSlope)
    assert.equal(n.position[1],out.ground.height(at))
    assert.ok(n.position[1]>=.04)
  }
  s.approve(p.id)
  s.approve(s.undo().id)
  assert.deepEqual(s.world,before)
})

test('同名两层只改所选，疏密保留姿态，每片大小与植株密度可分别验证',()=>{
  const s=pair(),old=compile(s.world),[a,b]=s.world.nodes,selection={ids:[b.id]}
  const g=properties(s,selection,'selected')
  assert.ok(g.abundance&&g.clump&&!g.density)
  const p=propose(s,[{...edit,abundance:.4}],selection,'selected')
  assert.deepEqual(p.diff,{added:[],removed:[],modified:[b.id],fields:[]})
  const next=compile(p.world)
  assert.ok(next.objects.length<old.objects.length)
  for(const n of next.objects)assert.deepEqual(old.byId.get(n.id),n)
  assert.deepEqual(next.objects.filter(n=>n.sourceId===a.id),old.objects.filter(n=>n.sourceId===a.id))
  assert.deepEqual(layer(p.world,1),{...layer(s.world,1),grove:{clump:3,abundance:.4}})
  s.approve(p.id)
  const size=propose(s,[{...edit,clump:1.25}],selection,'selected')
  assert.deepEqual(layer(size.world,1),{...layer(s.world,1),grove:{clump:1.25,abundance:.4}})
  s.discard(size.id)
  assert.throws(()=>propose(s,[{...edit,target:a.id,clump:8}],selection,'selected'),/超出/)
  assert.throws(()=>propose(s,[flowers],selection,'selected'),/超出/)
})

test('对照切回原场景或碰到同编号旧快照，仍按本次提案和确认前的真实数量显示',()=>{
  const s=pair(),[a,b]=s.world.nodes
  const original=compile(s.world)
  const actual=original.objects.filter(n=>n.sourceId===b.id).length
  const wrong=compile(new Session({...s.world,terrain:{water:1}}).world)
  assert.equal(wrong.objects.length,0)
  const p=propose(s,[{...edit,abundance:.4}],{ids:[b.id]},'selected')
  const next=compile(p.world),count=next.objects.filter(n=>n.sourceId===b.id).length
  assert.ok(count>0&&count<actual&&next.byId.has(original.objects.find(n=>n.sourceId===a.id)!.id))
  // First call is deliberately cold, with neither matching viewport.
  for(const current of [wrong,original,next,undefined]){
    const facts=reviewFacts(s.world,p,current?.ground,current)
    assert.equal(facts.length,2)
    assert.match(facts[1],/^品种 /)
    assert.ok(facts[0].includes(b.name+' '+actual+' → '+count+' 丛'))
    assert.ok(facts[0].includes('40%')&&facts[0].includes('3 米'))
  }
  s.discard(p.id)
  const cut=propose(s,[{...edit,abundance:0}],{ids:[b.id]},'selected')
  const lines=reviewFacts(s.world,cut,original.ground,original)
  assert.equal(lines.length,2)
  assert.match(lines[1],/^品种 /)
  assert.ok(lines[0].includes(actual+' → 0 丛'))
  const flooded=new Session(wrong.world)
  const wet=propose(flooded,[{...flowers,radius:6}],{ids:[]},'plant')
  const empty=reviewFacts(flooded.world,wet,next.ground,next)
  assert.ok(empty.some(f=>f.includes('0 丛'))&&empty.some(f=>f.includes('没有种下')))
})

test('三维物件笔迹只允许交集内单株，不能向下面的地表投影或调整整层',()=>{
  const s=pair(),out=compile(s.world),[a,b]=out.objects
  const stroke:Stroke={tool:'brush',points:[horizontal(b.position)],radius:3,surface:{ids:[b.id],samples:[b.position]}}
  const selection={ids:[a.id,b.id],stroke}
  const g=properties(s,selection,'selected')
  assert.ok(!g.abundance&&!g.clump)
  assert.throws(()=>propose(s,[flowers],selection,'plant'),/物件/)
  assert.throws(()=>propose(s,[flowers],selection),/物件/)
  assert.throws(()=>propose(s,[{...edit,abundance:.5}],selection,'selected'),/整片花草/)
  assert.throws(()=>propose(s,[{...edit,tint:'#4400ff'}],{ids:[a.id],stroke},'selected'),/没有匹配/)
  const p=propose(s,[{...edit,tint:'#4400ff'}],selection,'selected')
  assert.deepEqual(layer(p.world).excluded,[b.sample])
  assert.equal(p.diff.added.length,1)
  const next=compile(p.world)
  assert.equal(next.byId.get(p.diff.added[0])!.tint,'#4400ff')
  assert.deepEqual(next.byId.get(a.id),a)
  assert.ok(!next.byId.has(b.id))
})

test('整层与自身单株混选保留排除记录，提取株挪走后原地不会再次长出',()=>{
  for(const backwards of [false,true]){
    const s=pair(),initial=compile(s.world),n=initial.objects[0]
    const ids=backwards?[n.id,n.sourceId]:[n.sourceId,n.id]
    const g=properties(s,{ids},'selected')
    assert.ok(!g.abundance&&!g.clump)
    const p=propose(s,[{...edit,tint:'#b24222'}],{ids},'selected')
    assert.deepEqual(layer(p.world).excluded,[n.sample])
    assert.equal(p.diff.added.length,1)
    const id=p.diff.added[0]
    s.approve(p.id)
    const move=propose(s,[{...edit,dz:17}],{ids:[id]},'selected')
    const after=compile(move.world)
    assert.equal(after.byId.get(id)!.position[2],n.position[2]+17)
    assert.equal(after.byId.get(id)!.tint,'#b24222')
    assert.ok(!after.byId.has(n.id))
    assert.equal(after.objects.length,initial.objects.length)
    for(const o of initial.objects)if(o.id!==n.id){
      const next=after.byId.get(o.id)!
      assert.equal(next.tint,o.sourceId===n.sourceId?'#b24222':o.tint)
      assert.deepEqual(next.position,o.position)
    }
  }
})

test('只种植拒绝混用天空、删改、缺失资产和无效圈画，不产生半份预览',()=>{
  const s=pair(),selection:Selection={ids:[],stroke:{tool:'loop',radius:1,points:rect([0,0],12)}}
  for(const extra of [{action:'sky',hour:2},{action:'remove',target:'selection'},edit] as Action[])
    assert.throws(()=>propose(s,[flowers,extra],selection,'plant'),/超出/)
  assert.throws(()=>propose(s,[{...flowers,assets:['未导入']}],selection,'plant'),/没有/)
  assert.throws(()=>propose(s,[flowers],{ids:[],stroke:{tool:'loop',points:[[0,0],[2,2],[3,3]],radius:1}},'plant'),/闭环/)
  assert.throws(()=>propose(s,[{...flowers,clump:0}],selection,'plant'))
  assert.throws(()=>propose(s,[{...flowers,abundance:1.1}],selection,'plant'))
  assert.equal(s.preview,undefined)
  assert.equal(s.revision,1)
})

test('4096 米地图整片与狭长区域按总格数降密，保留两端与四角，超预算编辑明确拒绝',()=>{
  const s=new Session({...blank(),terrain:{span:4096}})
  const library=compile(s.world).library
  for(const area of [rect([0,0],4096),rect([0,0],4096,2)]){
    const init=planting(area,flowers.assets.map(id=>library.get(id)!))
    const {width,depth}=bounds(area),cell=Math.max(init.spacing,Math.sqrt(100/init.density))
    assert.ok(Math.ceil(width/cell)*Math.ceil(depth/cell)<=49000)
    const p=propose(s,[flowers],{ids:[],stroke:{tool:'loop',points:area,radius:2}},'plant')
    assert.equal(layer(p.world).density,init.density)
    const next=compile(p.world)
    assert.ok(next.objects.length>100&&next.objects.length<=49000)
    const limits=bounds(next.objects.map(n=>horizontal(n.position)))
    assert.ok(limits.left<-.45*width&&limits.right>.45*width)
    if(depth>100){
      for(const x of [-1,1])for(const z of [-1,1])
        assert.ok(next.objects.some(n=>x*n.position[0]>.42*width&&z*n.position[2]>.42*depth))
      const n=p.world.nodes[0]
      const large=new Session(p.world).propose([{op:'replace',node:{...n,scale:[2,1,2]}}])
      assert.throws(()=>compile(large.world),/缩小圈画范围/)
    }
    s.discard(p.id)
  }
})

test('新增障碍也要报告被挤开的花草，切回原版仍给出同一数量',()=>{
  const s=start()
  s.approve(propose(s,[{...flowers,radius:9}]).id)
  const before=compile(s.world)
  const p=propose(s,[{action:'shape',shape:'box',name:'台基',width:7,depth:5,height:1,surface:'stone',at:[50,50]}])
  const after=compile(p.world)
  const count=(v:typeof before)=>v.objects.filter(n=>n.sample!==undefined).length
  assert.ok(count(before)>count(after))
  assert.deepEqual(p.diff.modified,[])
  const fact='花带 随周围变化 '+count(before)+' → '+count(after)+' 丛'
  for(const site of [before,after])assert.ok(reviewFacts(s.world,p,site.ground,site).includes(fact))
  s.discard(p.id)
})
