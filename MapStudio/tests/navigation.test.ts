import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, Session, compile, buildNavigation, navigationSchema, gridPoint, traceSight, walk, Curve, streetCells, polygonArea, mid, inside,
  rect, type XYZ, type Traversal } from '../sdk/index.js'
import { banks, hall, lanes, jump, road, box, speedway, strategy, vault, variant, upland, type Scenario } from './navigation-cases.js'
import { linear, queries } from './navigation-nearest.js'

const graph=(s:Scenario,rules:Traversal={})=>buildNavigation(compile(s.world),s.data,{...s.rules,...rules})
const near=(x:number,y:number,tolerance=1e-6)=>assert.ok(Math.abs(x-y)<tolerance,x+' ≠ '+y)

test('bounded search matches full projection on loops, ties and smooth crossings',()=>{
  const curves=[new Curve([[-60,0],[60,0],[0,-60],[0,60],[-60,0]]),
    new Curve([[5.2,12],[120,-6.1],[68.2,-52],[10,20],[68,92]],.8),
    new Curve([[0,0],[30,0],[0,0]])]
  for(const c of curves)for(const p of [[0,0] as [number,number],...c.points,...queries(c,240)])
    assert.deepEqual(c.nearest(p),linear(c,p))
})

test('swept street turns retain area, trim same-level kerbs and keep underpass kerbs',()=>{
  const session=new Session(blank('交汇',1,'sweep'))
  const corner=road('curve',[[-12,0],[0,0],[0,12]])
  for(const yaw of [0,37,90]){
    const {ground}=compile(session.propose([{op:'insert',node:{...corner,rotation:[0,yaw,0]}}]).world)
    const street=ground.decks[0],cells=streetCells(ground,street,.52,.48)
    const area=cells.reduce((total,c)=>total+polygonArea([c.a.center,c.b.center,c.b.edge,c.a.edge]),0)
    // Rectangle areas minus the shared inner square plus an outer quarter circle.
    near(area,24*4-4+Math.PI,.05)
    for(const {a,b,edge} of cells)if(edge){
      near(street.curve.nearest(a.edge).distance,2)
      near(street.curve.nearest(b.edge).distance,2)
    }
  }
  for(const height of [0,4]){
    const {ground}=compile(session.propose([
      {op:'insert',node:road('lane',[[-12,0],[12,0]])},
      {op:'insert',node:road('cross',[[0,-12],[0,12]],'road',4,height)},
    ]).world)
    const cells=streetCells(ground,ground.decks[0],.52,.48)
    const joined=cells.filter(c=>c.edge&&Math.abs(mid(c.a.edge,c.b.edge)[0])<2)
    assert.equal(joined.length===0,height===0)
  }
})

test('swept street covers sampled corners, smooth bends, hairpins and closed tracks',()=>{
  const session=new Session(blank('转弯',1,'bends'))
  const cases=[
    road('turn',[[-12,0],[0,0],[0,12]]),
    road('bend',[[-12,0],[0,0],[0,12]],'road',4,0,.65),
    road('hairpin',[[-10,0],[0,0],[-10,3]]),
  ]
  const worlds=cases.map(node=>session.propose([{op:'insert',node}]).world).concat(speedway().world)
  for(const world of worlds){
    const {ground}=compile(world),r=ground.decks[0]
    const cells=streetCells(ground,r,.52,.48)
    const polygons=cells.map(({a,b})=>[a.center,b.center,b.edge,a.edge])
    for(let i=1;i<=300;i++)for(let side=-.91;side<1;side+=.2){
      const p=r.curve.at(i/301,side*r.width/2).point
      assert.ok(ground.deckAt(r,p),'missing support '+r.node.id+' '+p.join(','))
      assert.ok(polygons.some(poly=>inside(p,poly)),'missing surface '+r.node.id+' '+p.join(','))
    }
  }
})

test('independent sidecar validates references, limits and world identity',()=>{
  const site=compile(blank('平地',1,'tile'))
  const data={worldId:'tile',markers:[{id:'a',at:[0,0] as [number,number]}]}
  assert.equal(navigationSchema.parse(data).format,'zaojing/navigation@1')
  assert.throws(()=>buildNavigation(site,{...data,worldId:'another'}),/世界编号/)
  assert.throws(()=>buildNavigation(site,{...data,markers:[...data.markers,...data.markers]}),/重复/)
  assert.throws(()=>buildNavigation(site,{...data,links:[{id:'e',from:'a',to:'gone'}]}),/有效标记/)
  assert.throws(()=>buildNavigation(site,{...data,markers:[{id:'m',path:'gone',t:0}]}),/道路不存在/)
  assert.throws(()=>buildNavigation(site,data,{mode:'hex',spacing:.01}),/预算/)
  assert.throws(()=>buildNavigation(site,data,{mode:'square',spacing:5,maxSamples:10}),/预算/)
  assert.throws(()=>buildNavigation(site,data,{blockedRegions:['missing']}),/未知区域/)
  assert.throws(()=>buildNavigation(site,data,{closedLinks:['wrong']}),/未知连接/)
  assert.throws(()=>walk(site,[0,0,0],0,0,0),/步行参数/)
})

test('preview bank crossing, detour, isolation and reloading use measured surfaces',()=>{
  const s=banks(),session=new Session(s.world)
  const original=graph(s).route(...s.query)!
  near(original.length,48.177,.003)
  near(original.minWidth!,4)
  const draft=session.propose([{op:'delete',id:'near'}])
  const rerouted=graph({...s,world:draft.world}).route(...s.query)!
  near(rerouted.length-original.length,24)
  near(rerouted.minWidth!,2)
  const detour=compile(draft.world)
  let feet=rerouted.points[0]
  for(let i=1;i<rerouted.points.length;i++){
    const a=rerouted.points[i-1],b=rerouted.points[i]
    feet=walk(detour,feet,b[0]-a[0],b[2]-a[2])
  }
  near(feet[0],24)
  near(feet[2],0)
  assert.equal(session.world.nodes.length,s.world.nodes.length)
  const next=session.approve(draft.id)
  const reloaded=new Session(JSON.parse(JSON.stringify(next)))
  const narrow=graph({...s,world:reloaded.world},{radius:1.1})
  assert.equal(narrow.route(...s.query),null)
  assert.ok(narrow.rejections.some(r=>r.reason==='narrow'&&r.blocker==='far'))
  assert.equal(graph({...s,world:session.propose([{op:'delete',id:'far'}]).world}).route(...s.query),null)
  const large=graph(banks(2,37))
  near(large.route('shop','grove')!.length,large.route('grove','shop')!.length)
  near(large.route(...s.query)!.minWidth!,8)
})

test('approach points follow the final scale, pose and selection of placed objects',()=>{
  const session=new Session(blank('小院',1,'yard'))
  const house={...box('house',[4,0],2,2),scale:[1,1,2] as XYZ,rotation:[0,90,0] as XYZ}
  const data={worldId:'yard',markers:[
    {id:'door',object:'house',offset:[0,2] as [number,number]},{id:'end',at:[12,0] as [number,number]},
  ]}
  const rules={mode:'square' as const,window:[[-2,-6],[14,6]] as [[number,number],[number,number]]}
  const baseline=session.approve(session.propose([{op:'insert',node:house}]).id)
  near(buildNavigation(compile(baseline),data,rules).route('door','end')!.length,4)
  const move=session.propose([{op:'replace',node:{...house,position:[2,0,0]}}])
  near(buildNavigation(compile(move.world),data,rules).route('door','end')!.length,6)
  const remove=session.propose([{op:'delete',id:'house'}])
  assert.throws(()=>buildNavigation(compile(remove.world),data,rules),/定位物件/)
})

test('walk and route analyses agree on footbridge, wading and clearance',()=>{
  const s=banks(),site=compile(s.world)
  near(walk(site,[-24,.055,0],48,0)[0],24)
  near(walk(site,[24,.055,0],-48,0)[0],-24)
  const crossing=(side:number)=>buildNavigation(site,{worldId:site.world.id,markers:[
    {id:'a',at:[-20,side]},{id:'b',at:[20,side]}],links:[{id:'direct',from:'a',to:'b'}]},{mode:'links'})
  near(crossing(.4).route('a','b')!.minWidth!,3.2)
  assert.equal(crossing(1.8).route('a','b'),null)
  assert.ok(walk(site,[-20,.055,1.8],40,0)[0]<-4)
  const without=compile(variant(s,[{op:'delete',id:'near'}]).world)
  assert.ok(walk(without,[-10,0,0],20,0)[0]<0)
  const dry=new Session(blank('水池',1,'wet'))
  const wet=compile(dry.propose([{op:'insert',node:{id:'pool',name:'水池',body:{kind:'patch',area:rect([0,0],6),mode:'water',amount:.8,fade:0}}}]).world)
  const data={worldId:'wet',markers:[{id:'a',at:[-6,0] as [number,number]},{id:'b',at:[6,0] as [number,number]}],links:[{id:'edge',from:'a',to:'b'}]}
  assert.ok(walk(wet,[-6,0,0],12,0)[0]<0)
  near(walk(wet,[-6,0,0],12,0,.28,.48,{wade:.8})[0],6)
  assert.equal(buildNavigation(wet,data).rejections[0].reason,'water')
  near(buildNavigation(wet,data,{wade:.8}).route('a','b')!.length,12)
  const roof=compile(dry.propose([{op:'insert',node:road('low',[[-3,0],[3,0]],'bridge',2,1)}]).world)
  assert.ok(walk(roof,[0,0,-5],0,10)[2]<-1)
  near(walk(roof,[0,0,-5],0,10,.28,.48,{height:1})[2],5)
  assert.equal(roof.ground.deckAt(roof.ground.roads.get('low')!,[-3.1,0]),undefined)
  near(walk(roof,[-3.1,0,-5],0,10)[2],5)
})

test('diagonal movement grazes a rotated corner equally in both directions',()=>{
  const session=new Session(blank('转角',1,'corner'))
  const site=compile(session.propose([{op:'insert',node:box('rock',[-10.5,-10.5],6,6,0,3,27)}]).world)
  const a:XYZ=[-9,0,-7.5],b:XYZ=[-9.25,0,-7.375]
  assert.deepEqual(walk(site,a,-.25,.125),b)
  assert.deepEqual(walk(site,b,.25,-.125),a)
})

test('T junctions, blocker and redrawn road change both sides’ access costs',()=>{
  const s=lanes(),g=graph(s),baseline=g.compare(...s.compare!)
  near(baseline[0].left!,31)
  near(baseline[0].relative!,0)
  near(baseline[2].left!,baseline[3].right!)
  near(baseline[2].right!,baseline[3].left!)
  const wall=variant(s,[{op:'insert',node:box('work',[-6,0],1,8,0,1,22)}])
  const changed=graph(wall).compare(...s.compare!)
  near(changed[0].left!,45)
  near(changed[0].right!,31)
  near(changed[0].relative!,14/38)
  const edit=variant(s,[{op:'replace',node:road('main',[[-24,0],[-16,0],[-6,-5],[0,0],[24,0]])}])
  assert.ok(graph(edit).compare(...s.compare!)[0].delta!>0)
  const elevated:XYZ=[-6,4,0]
  assert.equal(traceSight(compile(wall.world),[-12,.7,0],[0,.7,0])?.id,'work')
  assert.equal(traceSight(compile(wall.world),elevated,[0,.7,0]),null)
})

test('square and axial hex use same walls and resource markers without diagonal shortcuts',()=>{
  near(Math.hypot(...gridPoint('hex',1,-1,3)),3)
  const sq=strategy('square'),hex=strategy('hex')
  const a=graph(sq),b=graph(hex)
  near(a.route(...sq.query)!.length,28)
  near(b.route(...sq.query)!.length,22)
  near(a.compare(...sq.compare!)[0].delta!,0)
  near(b.compare(...hex.compare!)[0].delta!,0)
  assert.ok(graph(sq,{radius:2.5}).route(...sq.query)!.length>28)
  const closed=graph(sq,{blockedRegions:['plot']})
  assert.equal(closed.route('a','clay'),null)
  assert.equal(closed.compare(...sq.compare!)[0].relative,null)
  assert.ok(graph(sq,{regionCosts:{plot:2}}).route('a','clay')!.cost>15)
  const depot=variant(sq,[{op:'insert',node:{id:'depot',name:'货场',position:[0,0,7],body:{kind:'building',width:6,depth:4}}}])
  assert.deepEqual(graph(depot).costs('a',['clay','ore']),[null,4])
})

test('layered crossing requires a real route through stairs and enough headroom',()=>{
  const s=hall(),g=graph(s),p=g.route(...s.query)!
  near(p.minHeadroom!,2.045)
  near(p.ascent-p.descent,4)
  assert.ok(g.route('under','gallery')!.length>56)
  assert.ok(p.segments.some(e=>e.source==='steps'))
  assert.equal(graph(s,{height:2.3}).route(...s.query),null)
  assert.equal(graph(variant(s,[{op:'delete',id:'steps'}])).route(...s.query),null)
  const site=compile(s.world)
  assert.equal(traceSight(site,[0,1,0],[0,6,0])?.id,'upper')
  assert.equal(traceSight(site,[0,1,-3],[0,1,3]),null)
  near(walk(site,[-20,0,0],20,0)[0],0)
})

test('loop closes without teleporting and catches insufficient carriageway',()=>{
  const s=speedway(),g=graph(s)
  const ids=['a','b','c','d','a']
  const lap=ids.slice(1).reduce((v,id,i)=>v+g.route(ids[i],id)!.length,0)
  near(lap,compile(s.world).ground.roads.get('track')!.curve.length)
  assert.equal(graph(s,{radius:3.1}).route('a','b'),null)
})

test('directed jump, gate state and low ceiling independently remove links',()=>{
  const s=jump(),g=graph(s)
  assert.ok(g.route('left','right')!.length>4)
  assert.equal(g.route('right','left'),null)
  assert.equal(graph(s,{maxJumpSpan:3.9}).route(...s.query),null)
  assert.equal(graph(variant(s,[{op:'insert',node:box('ceiling',[0,0],2,3,2.5,.2)}])).route(...s.query),null)
  const puzzle=vault()
  near(graph(puzzle).route(...puzzle.query)!.length,18)
  assert.equal(graph(puzzle,{closedLinks:['lock']}).route(...puzzle.query),null)
})

test('long authored open-world spline reports grade and can reject steep routes',()=>{
  const s=upland(),p=graph(s).route(...s.query)!
  assert.ok(p.length>1200&&p.maxSlope>0&&p.ascent>0&&p.descent>0)
  assert.equal(graph(s,{slope:p.maxSlope/2}).route(...s.query),null)
})
