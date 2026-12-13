import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, buildNavigation, compile, dist, epsilon, horizontal, rect, replayWalk, rotate, Session, walk, type NewNode, type XZ } from '../../sdk/index.js'
import { evaluatePlaySpace, suggestRepair, type PlayRules } from '../../sdk/playability/index.js'

function stage(...nodes:NewNode[]){
  const session=new Session(blank('小径',17,'field'))
  const p=session.propose([{op:'terrain',values:{span:24}},...nodes.map(node=>({op:'insert' as const,node}))])
  assert.equal(session.world.nodes.length,0)
  session.approve(p.id)
  return session
}
const box:NewNode={id:'post',name:'柱',body:{kind:'shape',width:1,depth:1,height:2}}
const rule=(a:XZ=[-5,0],b:XZ=[5,0]):PlayRules=>({
  data:{worldId:'field',markers:[{id:'a',at:a},{id:'b',at:b}],links:[{id:'link',from:'a',to:'b'}]},
  routes:[{id:'line',from:'a',to:'b',direct:true}],traversal:{mode:'links',radius:.3},
})
function suggest(s:Session,r=rule()){
  return suggestRepair(compile(s.world),r,'line','post')
}

test('只预览主动指定的单件改动，放弃不变，再确认后直走复核',()=>{
  const s=stage({...box,position:[0,0,.15]})
  const r=rule()
  r.traversal={...r.traversal,mode:'square',spacing:1,window:[[-8,-6],[8,6]]}
  r.routes[0].rear={radius:2}
  const site=compile(s.world)
  const hit=evaluatePlaySpace(site,r).routes[0]
  assert.equal(hit.directFailure?.blocker,'post')
  assert.ok(hit.flank)
  assert.ok(walk(site,hit.start,10,0,.3)[0]<0)
  assert.deepEqual(suggestRepair(site,r,'line','other'),[])
  assert.deepEqual(suggestRepair(site,r,'other','post'),[])
  const ops=suggest(s,r)
  assert.equal(ops.length,1)
  assert.equal(ops[0].op,'replace')
  assert.equal(s.preview,undefined)
  const p=s.propose(ops)
  assert.deepEqual(p.diff,{added:[],modified:['post'],removed:[],fields:[]})
  assert.ok(Math.abs(p.world.nodes[0].position[2]-.8)<=2*epsilon)
  s.discard(p.id)
  assert.equal(s.world,site.world)
  const next=compile(s.approve(s.propose(suggest(s,r)).id))
  assert.ok(evaluatePlaySpace(next,r).ok)
  assert.ok(Math.abs(walk(next,hit.start,10,0,.3)[0]-5)<epsilon)
  assert.deepEqual(suggest(s,r),[])
})

test('斜放盒沿斜线法向按旋转后的局部净空避让，反向同样通过',()=>{
  for(const yaw of [0,37,90]){
    const s=stage({...box,rotation:[0,yaw,0],scale:[2,1,.8]})
    const r=rule([-4,-3],[4,3])
    r.routes[0].minWidth=1.5
    const draft=s.propose(suggest(s,r))
    const next=compile(draft.world)
    const [x,z]=horizontal(next.byId.get('post')!.position)
    assert.ok(Math.abs(4*x+3*z)<epsilon)
    // Independently check the four corners of the expanded box.
    const sign=Math.sign(4*z-3*x)
    for(const u of [-1.75,1.75])for(const v of [-1.15,1.15]){
      const [dx,dz]=rotate([u,v],yaw)
      assert.ok(sign*(4*(z+dz)-3*(x+dx))/5>=epsilon/2)
    }
    assert.ok(evaluatePlaySpace(next,r).ok)
    assert.ok(evaluatePlaySpace(next,rule([4,3],[-4,-3])).ok)
    s.discard(draft.id)
  }
})

test('同一街段同时让开直线与实际折线，换方向、旋转和比例仍只挪到最近的一侧',()=>{
  for(const [yaw,k] of [[0,1],[37,1.5],[90,.75]]){
    const point=(x:number,z:number)=>rotate([x*k,z*k],yaw)
    const points=[point(-5,0),point(-.58,-.024),point(.57,.051),point(5,0)]
    const s=stage({id:'street',name:'路',body:{kind:'path',points,width:4*k,curve:0}},
      {...box,position:[0,.055,0],rotation:[0,yaw,0],scale:[k,1,k]})
    for(const [a,b] of [[points[0],points[3]],[points[3],points[0]]]){
      const r=rule(a,b)
      r.traversal={mode:'paths',radius:.3*k}
      r.data.links=[]
      const graph=(site:ReturnType<typeof compile>)=>buildNavigation(site,r.data,r.traversal)
      assert.equal(graph(compile(s.world)).route('a','b'),null)
      const p=s.propose(suggest(s,r))
      assert.deepEqual(p.diff.modified,['post'])
      const next=compile(p.world),node=next.byId.get('post')!
      // The two extrema are inside the expanded box's longitudinal span.
      // Displacement to the negative side is (.5 + .3 + .024) × scale,
      // versus (.5 + .3 + .051) × scale to the positive side.
      assert.ok(dist(horizontal(node.position),point(0,-.824))<=2*epsilon)
      const route=graph(next).route('a','b')!
      assert.ok(route.minWidth!>=.6*k)
      assert.ok(replayWalk(next,route,r.traversal).maxError!<epsilon)
      const {start,end}=evaluatePlaySpace(next,r).routes[0]
      assert.ok(dist(horizontal(walk(next,start,end[0]-start[0],end[2]-start[2],.3*k)),b)<epsilon)
      const edited=p.world.nodes.find(n=>n.id==='post')!
      s.discard(p.id)
      const [x,z]=point(0,-.824+5*epsilon/k)
      const closer=s.propose([{op:'replace',node:{...edited,position:[x,.055,z]}}])
      const tight=compile(closer.world)
      assert.equal(evaluatePlaySpace(tight,r).routes[0].directFailure,null)
      assert.equal(graph(tight).route('a','b'),null)
      s.discard(closer.id)
    }
  }
})

test('圆柱让出指定的街道净宽，忽略横穿的支路和选段以外的回头弯',()=>{
  const side:NewNode={id:'cross',name:'支路',body:{kind:'path',points:[[0,-4],[0,4]],width:1}}
  const post:NewNode={...box,body:{kind:'shape',shape:'cylinder',width:1,depth:1,height:2},position:[0,.055,.15]}
  const points:XZ[]=[[-5,0],[-.5,.04],[.5,.04],[5,0],[6,3],[0,3],[0,1.3]]
  const s=stage(side,{id:'lane',name:'路',body:{kind:'path',points,width:4,curve:0}},post)
  const r=rule()
  r.routes[0].minWidth=1.2
  const p=s.propose(suggest(s,r))
  assert.ok(Math.abs(compile(p.world).byId.get('post')!.position[2]-1.14)<=2*epsilon)
  s.discard(p.id)
  const unrelated=stage(side,post)
  const q=unrelated.propose(suggest(unrelated,r))
  assert.ok(Math.abs(compile(q.world).byId.get('post')!.position[2]-1.1)<=2*epsilon)
  unrelated.discard(q.id)
})

test('两点之间绕远的道路不扩大直走需要的位移',()=>{
  const points:XZ[]=[[-5,0],[-3,4],[-1,.06],[1,.06],[5,0]]
  const s=stage({id:'lane',name:'远弯',body:{kind:'path',points,width:4,curve:0}},
    {...box,position:[0,.055,.2]})
  const r=rule()
  r.data.markers=[{id:'a',path:'lane',t:0},{id:'b',path:'lane',t:1}]
  const p=s.propose(suggest(s,r))
  assert.ok(Math.abs(compile(p.world).byId.get('post')!.position[2]-.8)<=2*epsilon)
  s.discard(p.id)
})

test('同一条道上两个障碍不能用挪开第一个冒充修通',()=>{
  const s=stage(box,{...box,id:'later',position:[3,0,0]})
  assert.equal(evaluatePlaySpace(compile(s.world),rule()).routes[0].directFailure?.blocker,'post')
  assert.deepEqual(suggest(s),[])
})

test('不动锁定、锚定、摆件支架、悬空和标记依附的物件',()=>{
  const road:NewNode={id:'lane',name:'道',body:{kind:'path',points:[[-5,0],[5,0]]}}
  const table:NewNode={...box,body:{kind:'prop',asset:'desk',height:1.17}}
  const book:NewNode={id:'child',name:'书',body:{kind:'prop',asset:'books'},rest:'post',snap:'absolute',position:[0,.78,0]}
  for(const s of [stage({...box,locked:true}),stage(road,{...box,anchor:{path:'lane',t:.5,side:0}}),
    stage(table,book),stage({...box,position:[0,.1,0]})])assert.deepEqual(suggest(s),[])
  const r=rule()
  r.data.markers!.push({id:'goal',object:'post',offset:[0,2]})
  assert.deepEqual(suggest(stage(box),r),[])
})

test('保留其他已通过的路线。选另一侧或不给建议',()=>{
  const r=rule(),s=stage({...box,position:[0,0,.1]})
  for(const side of [1,-1]){
    const id=side>0?'south':'north'
    r.data.markers!.push({id:id+'a',at:[-5,side]},{id:id+'b',at:[5,side]})
    r.data.links!.push({id:id+'link',from:id+'a',to:id+'b'})
    r.routes.push({id,from:id+'a',to:id+'b',direct:true})
    const ops=suggest(s,r)
    if(side>0){
      const draft=s.propose(ops)
      assert.ok(draft.world.nodes[0].position[2]<0)
      assert.ok(evaluatePlaySpace(compile(draft.world),r).ok)
      s.discard(draft.id)
    }else assert.deepEqual(ops,[])
  }
})

test('即使区域达标或另一资源已经失联，也不能挡住原本能到的目标',()=>{
  const s=stage(box),r=rule()
  r.data.regions=[{id:'area',area:rect([0,0],5)}]
  const targets=['north','south']
  r.data.markers!.push({id:'north',at:[0,-1]},{id:'south',at:[0,1]},{id:'lost',at:[0,4]})
  for(const from of ['a','b'])for(const to of targets)r.data.links!.push({id:from+to,from,to})
  assert.equal(suggest(s,r).length,1)
  r.zones=[{id:'zone',region:'area',from:'a',targets,minReachable:1}]
  assert.equal(evaluatePlaySpace(compile(s.world),r).zones[0].reachable.length,2)
  assert.deepEqual(suggest(s,r),[])
  delete r.zones
  r.resources=[{id:'resource',left:'a',right:'b',targets:[...targets,'lost'],maxRelative:.05}]
  assert.deepEqual(evaluatePlaySpace(compile(s.world),r).resources[0].rows.map(row=>row.ok),[true,true,false])
  assert.deepEqual(suggest(s,r),[])
})

test('避开世界边界、已有占地、水面和保护区',()=>{
  const rim=stage({...box,position:[0,0,11.1]})
  const p=rim.propose(suggest(rim,rule([-5,11],[5,11])))
  assert.ok(p.world.nodes[0].position[2]<11)
  rim.discard(p.id)
  const other:NewNode={...box,id:'other',position:[0,0,-1.5]}
  for(const mode of ['protect','water'] as const){
    const s=stage(box,other,{id:'patch',name:'区域',body:{kind:'patch',mode,area:rect([0,1.2],1,.5),fade:0}})
    assert.deepEqual(suggest(s),[])
  }
})

test('单件平移如果会让被抑制的散布实例重新出现，也不提案',()=>{
  const scatter:NewNode={id:'layer',name:'小石',body:{kind:'scatter',assets:['crate'],area:rect([0,0],1),
    minScale:.05,maxScale:.05,spacing:1,density:100}}
  const s=stage(scatter)
  const [x,,z]=compile(s.world).objects[0].position
  s.approve(s.propose([{op:'insert',node:{...box,position:[x,0,z]}}]).id)
  assert.equal(compile(s.world).objects.length,1)
  const r=rule([-5,z],[5,z])
  r.traversal!.radius=.6
  assert.deepEqual(suggest(s,r),[])
})

test('从路面移到地面用 relocate 校正道具落脚的高度',()=>{
  const lane:NewNode={id:'lane',name:'小道',body:{kind:'path',points:[[-5,0],[5,0]],width:1}}
  const s=stage(lane,{...box,body:{kind:'prop',asset:'crate',height:1.5},position:[0,.055,0]})
  const p=s.propose(suggest(s))
  assert.equal(p.world.nodes[1].position[1],0)
  assert.ok(evaluatePlaySpace(compile(p.world),rule()).ok)
  s.discard(p.id)
})
