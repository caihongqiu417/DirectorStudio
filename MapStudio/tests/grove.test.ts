import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,compile,dist,edgeDistance,extract,foundation,horizontal,inside,overlaps,propBox,readWorld,rect,separate,Session,worldXZ,
  type Compiled,type NewNode,type PlacedNode,type XZ} from '../sdk/index.js'
import {brush,distribution,mixes,site} from './grove-cases.js'

const area=(snapshot:Compiled)=>snapshot.objects.filter(n=>n.sample!==undefined)
function radius(snapshot:Compiled,n:PlacedNode){
  assert.equal(n.body.kind,'prop')
  const model=snapshot.library.get(n.body.asset)!,box=propBox(n,model)
  return Math.max(model.radius*n.scale[0],box?Math.hypot(...box.half):0)
}

function checkSpace(snapshot:Compiled){
  const points=area(snapshot).map(n=>{
    const source=snapshot.world.nodes.find(m=>m.id===n.sourceId)!
    assert.equal(source.body.kind,'scatter')
    const p=horizontal(n.position),r=radius(snapshot,n),outline=source.body.area.map(q=>worldXZ(source,q))
    assert.ok(inside(p,outline)&&edgeDistance(p,outline)>=r-1e-8)
    assert.ok(Math.max(...p.map(Math.abs))+r<=snapshot.world.terrain.span/2+1e-8)
    return {p,r,spacing:source.body.spacing,group:n.sourceId}
  })
  for(const [i,a] of points.entries())for(let j=0;j<i;j++){
    const b=points[j]
    assert.ok(dist(a.p,b.p)>=Math.max(a.r+b.r,a.group===b.group?a.spacing:0)-1e-8)
  }
}

test('旧版散布不生成群落字段，插入新群落仍保留原先的每棵树',()=>{
  const original=brush(8,mixes.timber,{grove:undefined,density:14,spacing:1.1})
  const saved=JSON.parse(JSON.stringify(site([original]).world))
  assert.ok(!('grove' in saved.nodes[0].body))
  const old=compile(readWorld(saved))
  assert.deepEqual(old.objects.map(n=>n.body.kind==='prop'&&n.body.asset),
    ['pine','birch','pine','birch','pine','pine','pine','pine'])
  assert.deepEqual(old.objects[0].position,[-2.8631306725124346,0,-3.409050724045888])
  const mixed=site([brush(12,undefined,{},'herbs'),original])
  assert.ok(mixed.objects.length>old.objects.length)
  for(const n of old.objects)assert.deepEqual(mixed.byId.get(n.id),n)
  assert.deepEqual(mixed.obstacles,old.obstacles)
})

test('降繁茂度只稀疏原群落，不挪动邻株和第二层，零繁茂度不报警',()=>{
  const back=brush(22,mixes.grass,{seed:1},'back')
  const measure=(abundance:number)=>site([brush(20,undefined,{grove:{abundance,clump:3}}),back])
  let prev=measure(1)
  const secondary=prev.objects.filter(n=>n.sourceId==='back')
  assert.ok(secondary.length>5)
  for(const a of [.82,.6,.4,.2,0]){
    const next=measure(a)
    assert.ok(next.objects.length<prev.objects.length)
    for(const n of next.objects)assert.deepEqual(prev.byId.get(n.id),n)
    assert.deepEqual(next.objects.filter(n=>n.sourceId==='back'),secondary)
    checkSpace(next)
    prev=next
  }
  assert.deepEqual(prev.objects,secondary)
  assert.deepEqual(prev.notes,[])
})

test('在旧树林逐株提取新实体，旧算法对手工物件的间距不应挤掉相邻旧树',()=>{
  const legacy=brush(16,['birch'],{grove:undefined,density:20,spacing:.7},'legacy')
  for(const asset of ['pine','crate','generator']){
    const original=site([legacy,brush(16,[asset],{density:80,spacing:.6})]),s=new Session(original.world)
    const group=original.objects.filter(n=>n.sourceId==='fresh')
    assert.ok(group.length>0)
    for(const n of group){
      const p=s.propose(extract(original,n.id))
      assert.deepEqual(area(compile(p.world)),original.objects.filter(m=>m.id!==n.id))
      s.discard(p.id)
    }
  }
})

test('多种资产成片，满繁茂度仍留成片空隙，减小团簇尺度会降低局部同种率',()=>{
  const stats=(clump:number)=>distribution(site([brush(30,undefined,{grove:{clump,abundance:1}})]),30)
  const broad=stats(3),fine=stats(.5)
  assert.ok(broad.n>450&&Object.keys(broad.species).length===4)
  assert.ok(broad.empty1m>.18&&broad.empty2m>.015)
  assert.ok(broad.sameNearest!>broad.randomSame!+.3)
  assert.ok(broad.sameNearest!>fine.sameNearest!+.2)
})

test('单株提取、放弃、确认、重开、删除、撤销和锁沿用既有事务',()=>{
  const initial=site([brush(12)],{form:'hills',relief:2})
  const s=new Session(initial.world),a=initial.objects[0],b=initial.objects[1]
  const {ops,promoted}=separate(initial,[a.id,b.id])
  const p=s.propose(ops)
  assert.deepEqual(s.world,initial.world)
  const edited=compile(p.world)
  for(const n of [a,b]){
    const promotedNode=edited.byId.get(promoted.get(n.id)!.id)!
    assert.ok(!edited.byId.has(n.id))
    for(const key of ['position','rotation','scale','body'] as const)assert.deepEqual(promotedNode[key],n[key])
  }
  assert.deepEqual(area(edited),initial.objects.slice(2))
  s.discard(p.id)
  assert.deepEqual(compile(s.world).objects,initial.objects)
  s.approve(s.propose(ops).id)
  const reopened=compile(readWorld(JSON.parse(JSON.stringify(s.world))))
  assert.deepEqual(reopened.objects,edited.objects)
  const del=s.propose(extract(reopened,initial.objects[2].id,true))
  assert.deepEqual(area(compile(del.world)),initial.objects.slice(3))
  s.approve(del.id)
  s.approve(s.undo().id)
  assert.deepEqual(compile(s.world).objects,reopened.objects)
  s.approve(s.propose([{op:'lock',id:'fresh',value:true}]).id)
  const locked=compile(s.world)
  assert.ok(area(locked).every(n=>n.locked))
  assert.throws(()=>s.propose(extract(locked,initial.objects[2].id)),/已锁定/)
})

test('转动平移整个圈画轮廓保留原样，缩放后按世界米裁剪并限制间距',()=>{
  const base=brush(16,undefined,{area:[[-8,-8],[8,-8],[8,1],[0,1],[0,8],[-8,8]],spacing:.77})
  const original=site([base])
  const moved=site([{...base,rotation:[0,-47,0],position:[5,1,13]}])
  assert.equal(original.objects.length,moved.objects.length)
  for(const n of original.objects){
    const m=moved.byId.get(n.id)!
    assert.deepEqual(horizontal(m.position),worldXZ(moved.world.nodes[0],horizontal(n.position)))
    assert.equal(m.position[1],1)
    assert.equal(m.rotation[1],n.rotation[1]-47)
    assert.deepEqual(m.body,n.body)
    assert.deepEqual(m.scale,n.scale)
  }
  const clipped=site([{...base,rotation:[0,32,0],scale:[2,1,.8]}],{span:21})
  assert.ok(clipped.objects.length>50)
  checkSpace(clipped)
})

test('旋转台阶、地台、河岸、道路、保护、清除、窄水片和实体均避让',()=>{
  const paint:NewNode[]=(['clear','protect','water'] as const).map((mode,i)=>({
    id:mode,name:mode,position:[-10,0,-10+10*i],rotation:[0,33,0],scale:[1.7,1,.8],
    body:{kind:'patch',mode,area:rect([0,0],mode==='water'?.1:3,7),amount:.05}}))
  const features:NewNode[]=[...paint,
    {id:'gate',name:'门',position:[3,0,1],rotation:[0,29,0],scale:[1.2,1.1,1.6],
      body:{kind:'building',entry:'through',frame:'portal',floorHeight:4.8}},
    {id:'road',name:'通道',body:{kind:'path',points:[[-19,-9],[0,-8],[19,-3]],width:2}},
    {id:'river',name:'河',body:{kind:'path',use:'river',points:[[-17,14],[2,10],[17,13]],width:2.5}},
    {id:'box',name:'箱子',body:{kind:'shape',width:4},position:[12,0,2],rotation:[0,65,0]},
    {id:'manual',name:'手工放置',body:{kind:'prop',asset:'silvergrass',solid:false},position:[-5,0,4]},
  ]
  for(const avoidRoads of [true,false]){
    const snapshot=site([brush(32,undefined,{avoidRoads}),...features])
    assert.ok(area(snapshot).length>250)
    const gate=snapshot.byId.get('gate')!,manual=snapshot.byId.get('manual')!
    assert.equal(gate.body.kind,'building')
    const building=foundation(gate,gate.body)
    let onRoad=0
    for(const n of area(snapshot)){
      const p=horizontal(n.position),r=radius(snapshot,n)
      assert.ok(building.gap(p)>r)
      for(const mask of snapshot.ground.masks)assert.ok(!inside(p,mask.points)&&edgeDistance(p,mask.points)>r)
      for(const road of snapshot.ground.roads.values()){
        const margin=road.curve.nearest(p).distance-road.width/2-r
        if(road.route.use==='river'||avoidRoads)assert.ok(margin>=.32-1e-8)
        else if(margin<0)onRoad++
      }
      assert.ok(!snapshot.obstacles.some(o=>overlaps(o,p,r)))
      assert.ok(dist(horizontal(manual.position),p)>=r+radius(snapshot,manual))
    }
    if(!avoidRoads)assert.ok(onRoad>0)
  }
})

test('海岸坡度及世界水位的边缘探针，随高度与局部坡度放行',()=>{
  const shore={form:'shore' as const,span:48,relief:8,water:0}
  const make=(maxSlope:number)=>site([brush(42,undefined,{maxSlope})],shore)
  const snapshot=make(14)
  assert.ok(snapshot.objects.length>100&&snapshot.objects.length<make(90).objects.length)
  for(const n of snapshot.objects){
    const p=horizontal(n.position),r=radius(snapshot,n)
    assert.equal(n.position[1],snapshot.ground.height(p))
    assert.ok(n.position[1]>=.04&&snapshot.ground.slope(p)<=14)
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4
      assert.ok(snapshot.ground.height([p[0]+r*Math.cos(a),p[1]+r*Math.sin(a)])>=.04)
    }
  }
})

test('旧林下素材与上传的长形静态资产采用实际量测包围盒，提取后不挤入',()=>{
  const mine={id:'custom',hash:'a'.repeat(64),height:.7,radius:.12,bounds:{width:2.5,depth:.65,low:0},
    name:'用户长形道具',source:'测试',license:'测试'}
  const input=readWorld({...blank(),assets:[mine],nodes:[
    brush(30,undefined,{assets:['custom','generator','fern','shrub'],density:190,spacing:.3}),
    brush(30,mixes.woodland,{density:85,spacing:.6,seed:3},'under'),
  ]})
  const snapshot=compile(input)
  assert.ok(snapshot.objects.length>100)
  assert.ok(snapshot.objects.some(n=>n.body.kind==='prop'&&n.body.asset==='custom'))
  assert.ok(snapshot.obstacles.length>20)
  checkSpace(snapshot)
  const s=new Session(input)
  const id=snapshot.obstacles[0].id
  const split=compile(s.propose(extract(snapshot,id)).world)
  assert.deepEqual(area(split),snapshot.objects.filter(n=>n.id!==id))
})

test('大圈初始降密，超预算再放大拒绝不截断，空域有提示，隐藏图层不参与生成',()=>{
  const large=brush(100)
  assert.ok(large.body.density<brush().body.density)
  assert.ok(Math.ceil(100/Math.sqrt(100/large.body.density))**2<=49000)
  const huge={...large,scale:[2,1,2] as [number,number,number]}
  assert.throws(()=>site([huge]),/缩小圈画范围/)
  assert.equal(site([{...huge,visible:false}]).objects.length,0)
  const lake=site([brush()],{water:1})
  assert.equal(lake.objects.length,0)
  assert.match(lake.notes[0],/坡度/)
})
