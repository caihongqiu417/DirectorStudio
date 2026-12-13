import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import {
  Session, blank, buildNavigation, checkDerivedChanges, compile, dist, horizontal,
  readWorld, rect, v3, walk, walker, worldXZ,
  type Compiled, type NewNode, type Op, type Terrain, type XZ,
} from '../../sdk/index.js'
import { planLandform } from '../../sdk/playability/terrain.js'

function scene(nodes:NewNode[]=[],terrain:Partial<Terrain>={}){
  const session=new Session(blank('起坡测试',102))
  const ops:Op[]=[{op:'terrain',values:terrain},...nodes.map(node=>({op:'insert' as const,node}))]
  session.approve(session.propose(ops).id)
  return session
}
function hill(session:Session,p:XZ){
  const site=compile(session.world)
  const ops=planLandform(site,p)
  assert.deepEqual(ops,planLandform(site,p))
  assert.equal(ops.length,1)
  const preview=session.propose(ops)
  assert.equal(preview.diff.added.length,1)
  assert.deepEqual(preview.diff.modified,[])
  const next=compile(preview.world)
  assert.deepEqual(checkDerivedChanges(site,next).notes,[])
  const rise=next.ground.height(p)-site.ground.height(p)
  assert.ok(rise>=.2)
  const mask=next.ground.masks.at(-1)!
  assert.equal(mask.patch.mode,'raise')
  assert.ok(mask.patch.fade>0)
  assert.ok(Math.abs(mask.patch.amount-rise)<1e-6)
  for(const edge of mask.points){
    assert.ok(Math.max(...edge.map(Math.abs))<site.world.terrain.span/2)
    assert.equal(next.ground.height(edge),site.ground.height(edge))
  }
  return {site,next,rise,preview,ops}
}
function walkSegment(site:Compiled,a:XZ,b:XZ){
  let feet=v3(a,site.ground.floor(a))
  const count=Math.ceil(dist(a,b)/.1)
  for(let i=0;i<count;i++)feet=walk(site,feet,(b[0]-a[0])/count,(b[1]-a[1])/count)
  assert.ok(dist(horizontal(feet),b)<1e-6)
  assert.ok(Math.abs(feet[1]-site.ground.floor(b))<1e-6)
}

test('选定位置只抬高一片缓坡，放弃后原地可重做，确认重开后仍可单独选取',()=>{
  const session=scene([],{span:60}),original=session.world
  const p:XZ=[-8,4]
  const {rise,preview,ops,next}=hill(session,p)
  assert.equal(session.world,original)
  assert.deepEqual(planLandform(next,p),[])
  session.discard(preview.id)
  assert.equal(session.world,original)
  const world=session.approve(session.propose(ops).id)
  const reopened=compile(readWorld(JSON.parse(JSON.stringify(world))))
  assert.ok(reopened.byId.has(preview.diff.added[0]))
  assert.equal(reopened.ground.height(p),rise)
  walkSegment(reopened,[-20,4],[4,4])
  walkSegment(reopened,[4,4],[-20,4])
})

test('地块扩大与落点变化按实有空间改变坡高，靠边时收窄',()=>{
  const small=hill(scene([],{span:12}),[0,0])
  const large=hill(scene([],{span:60}),[0,0])
  const edge=hill(scene([],{span:60}),[25,0])
  assert.ok(Math.abs(large.rise/small.rise-5)<1e-5)
  assert.ok(edge.rise<large.rise)
  for(const point of [[30,0],[-31,2],[NaN,2],[1,Infinity]] as XZ[])
    assert.deepEqual(planLandform(large.site,point),[])
})

test('保留整平道路横断面、双向路径和带门廊的旋转地基',()=>{
  const session=scene([
    {id:'road',name:'路',locked:true,body:{kind:'path',points:[[-24,0],[24,0]],width:3,gradeLimit:.18}},
    {id:'house',name:'屋',position:[3,0,13],rotation:[0,166,0],scale:[1.1,1,1.2],
      body:{kind:'building',depth:5,width:6,porch:1,entry:'front'}},
  ])
  const {site,next}=hill(session,[-8,12])
  const road=site.ground.roads.get('road')!
  const house=site.byId.get('house')!
  for(const point of [[0,0],[0,4],worldXZ(house,[0,4.3])] as XZ[])
    assert.deepEqual(planLandform(site,point),[])
  for(let i=0;i<=96;i++)for(const side of [-1.5,0,1.5]){
    const p=road.curve.at(i/96,side).point
    assert.equal(site.ground.floor(p),next.ground.floor(p))
  }
  const markers=[{id:'start',path:'road',t:0},{id:'end',path:'road',t:1}]
  const route=(s:Compiled)=>buildNavigation(s,{worldId:s.world.id,markers})
  const before=route(site),after=route(next)
  for(const [a,b] of [['start','end'],['end','start']]){
    assert.ok(before.route(a,b))
    assert.deepEqual(after.route(a,b),before.route(a,b))
  }
})

test('薄保护带、整平台地与河岸均按完整轮廓退让，拒绝水下和贴岸点',()=>{
  const session=scene([
    {id:'strip',name:'保留',position:[4,0,2],rotation:[0,37,0],
      body:{kind:'patch',mode:'protect',area:rect([0,0],.05,13),fade:2}},
    {id:'bench',name:'台地',body:{kind:'patch',mode:'level',area:rect([-20,4],8,8),amount:2}},
    {id:'pond',name:'水塘',body:{kind:'patch',mode:'water',area:rect([20,0],6,6)}},
    {id:'river',name:'河流',body:{kind:'path',use:'river',width:5,points:[[-25,-14],[25,-14]]}},
  ])
  const {site,next}=hill(session,[-4,8])
  for(const point of [[4,2],[-20,4],[20,0],[2,-14],[2,-10.3]] as XZ[])
    assert.deepEqual(planLandform(site,point),[])
  for(const mask of site.ground.masks)for(const p of mask.points){
    assert.equal(site.ground.height(p),next.ground.height(p))
    assert.equal(site.ground.waterAt(p),next.ground.waterAt(p))
  }
  assert.deepEqual(planLandform(compile(scene([],{water:1}).world),[0,0]),[])
})

test('起伏地形保留原高程差，沿过坡剖面往返可走',()=>{
  const {site,next,rise}=hill(scene([],{span:120,form:'hills',relief:4,profile:'weathered'}),[3,5])
  let peak=0
  for(let i=-200;i<=200;i++){
    const p:XZ=[3+i/10,5]
    peak=Math.max(peak,next.ground.slope(p))
    assert.ok(next.ground.height(p)>=site.ground.height(p))
  }
  assert.ok(peak<30)
  walkSegment(next,[-17,5],[23,5])
  walkSegment(next,[23,5],[-17,5])
  console.log({riseM:rise,peakSlopeDeg:peak})
})

test('重开街景，在路边起坡后检查原步行路线、街道和所有物件',()=>{
  const path=process.env.LANDFORM_PROJECT
  const session=path
    ?new Session(readWorld(JSON.parse(strFromU8(unzipSync(readFileSync(path))['world.json']))))
    :new Session(blank())
  if(!path){
    const example=JSON.parse(readFileSync(new URL('./player-example.json',import.meta.url),'utf8'))
    session.approve(session.propose(example.ops).id)
  }
  const {site,next,rise}=hill(session,[0,8])
  assert.deepEqual(planLandform(site,[0,0]),[])
  for(const road of site.ground.decks){
    for(let i=0;i<=100;i++)for(const side of [-.5,0,.5]){
      const p=road.curve.at(i/100,side*road.width).point
      assert.equal(site.ground.height(p),next.ground.height(p))
    }
  }
  const attempt=(s:Compiled)=>walk(s,[-4,s.ground.floor([-4,0]),0],8,0,walker.radius)
  assert.deepEqual(attempt(next),attempt(site))
  assert.ok(attempt(next)[0]<0)
  walkSegment(next,[-4,2],[4,2])
  console.log({fixture:path??'player-example.json',riseM:rise,feet:attempt(next)})
})
