import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assetSchema,blank,buildNavigation,compile,exchangeSchema,propBox,rotate,Session,
  traceSight,walk,type Asset,type Compiled,type NewNode,type XZ,type XYZ} from '../sdk/index.js'

// Synthetic upright assembly. Both dimensions of its through-opening are
// relative to the original height, even when the model is wider than tall.
const asset:Asset={id:'part',name:'分件',hash:'a'.repeat(64),height:3.2,radius:2.6,
  bounds:{width:1.6,depth:.18,low:0},portal:{width:.625,height:.75},
  source:'合成几何',license:'测试',tags:[]}
const piece:NewNode={id:'piece',name:'构件',body:{kind:'prop',asset:asset.id},
  position:[-8,0,4],snap:'absolute'}
const scene=(item:Asset=asset,node:NewNode=piece)=>compile(new Session({...blank(),assets:[item],nodes:[node]}).world)
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,a+' ≠ '+b)
function point(site:Compiled,x:number,z:number,y=0):XYZ{
  const n=site.objects[0],[u,v]=rotate([x,z],n.rotation[1])
  return [n.position[0]+u,y,n.position[2]+v]
}
function route(site:Compiled,radius:number,height:number){
  const at=(z:number):XZ=>{
    const [x,,v]=point(site,0,z)
    return [x,v]
  }
  return buildNavigation(site,{worldId:site.world.id,markers:[{id:'a',at:at(2)},{id:'b',at:at(-2)}],
    links:[{id:'across',from:'a',to:'b',twoWay:true}]},{mode:'links',radius,height,resolution:.05})
}

test('门洞随资产预览、放弃、确认、撤回、重做和 JSON 重开，整件只有一个对象编号',()=>{
  const s=new Session(blank()),base=s.world
  const preview=()=>s.propose([{op:'asset',asset},{op:'insert',node:piece}])
  const p=preview()
  assert.equal(compile(p.world).obstacles.length,3)
  assert.equal(s.world,base)
  s.discard(p.id)
  assert.equal(s.world.assets.length,0)
  assert.throws(()=>s.approve(p.id))
  s.approve(preview().id)
  s.approve(s.undo().id)
  assert.equal(s.world,base)
  s.approve(s.redo().id)
  const reopened=new Session(JSON.parse(JSON.stringify(s.world)))
  const site=compile(reopened.world)
  assert.deepEqual(site.library.get(asset.id)!.portal,asset.portal)
  assert.deepEqual(site.obstacles,compile(p.world).obstacles)
  assert.equal(site.objects.length,1)
  assert.equal(site.byId.size,1)
  assert.ok(site.obstacles.every(o=>o.id===piece.id&&!o.round))
  assert.deepEqual(exchangeSchema.shape.obstacles.parse(site.obstacles),site.obstacles)
})

test('不同朝向与非等比缩放只改变物理尺寸，门垛和过梁不重叠，外框保持完整',()=>{
  for(const yaw of [0,31,90,-127,180]){
    const site=scene(asset,{...piece,position:[-7,1.43,12],rotation:[0,yaw,0],scale:[.8,1.1,.75],
      body:{kind:'prop',asset:asset.id,height:4}})
    const node=site.objects[0],outer=propBox(node,site.library.get(asset.id)!)!
    const half=4*1.6*.8/2,gap=4*.625*.8/2,depth=4*.18*.75/2
    const bottom=1.43,top=bottom+4*1.1,ceiling=bottom+4*1.1*.75
    near(outer.half[0],half);near(outer.half[1],depth)
    const jambs=site.obstacles.filter(o=>o.low===outer.low)
    const beam=site.obstacles.find(o=>o.low>outer.low)!
    assert.equal(jambs.length,2)
    near(beam.low,ceiling);near(beam.high,top)
    assert.deepEqual(beam.center,outer.center)
    assert.deepEqual(beam.half,outer.half)
    const centers=jambs.map(o=>{
      const [u,v]=rotate([o.center[0]-outer.center[0],o.center[1]-outer.center[1]],-yaw)
      near(v,0);near(o.yaw,yaw);near(o.half[1],depth)
      near(o.low,bottom);near(o.high,ceiling)
      near(Math.abs(u)+o.half[0],half);near(Math.abs(u)-o.half[0],gap)
      return u
    })
    near(centers[0]+centers[1],0)
  }
})

test('双向走动、视线与导航读同一净空，过高、过宽和撞门垛均受阻',()=>{
  for(const yaw of [0,-42,90,151]){
    const site=scene(asset,{...piece,rotation:[0,yaw,0]})
    const graph=route(site,.25,1.8)
    for(const sign of [1,-1]){
      const from=point(site,0,2*sign),to=point(site,0,-2*sign)
      const result=walk(site,from,to[0]-from[0],to[2]-from[2],.25,.21,{height:1.8})
      near(result[0],to[0]);near(result[2],to[2])
      const road=sign===1?graph.route('a','b'):graph.route('b','a')
      assert.ok(road&&road.minWidth!==null&&road.minHeadroom!==null)
      near(road.minWidth,2);near(road.minHeadroom,2.4)
    }
    const ray=(x:number,y:number)=>traceSight(site,point(site,x,2,y),point(site,x,-2,y))
    assert.equal(ray(0,2.39),null)
    assert.equal(ray(0,2.41)?.id,piece.id)
    for(const side of [-1,1])assert.equal(ray(side*1.01,1)?.id,piece.id)
    for(const [r,h] of [[.25,2.41],[1.01,1.8]]){
      const blocked=route(site,r,h)
      assert.equal(blocked.route('a','b'),null)
      assert.ok(blocked.rejections.some(v=>v.blocker===piece.id))
    }
  }
})

test('同名无开口、无实测轮廓、倾斜或非零底界保持原碰撞，隐藏与非实体不增加阻挡',()=>{
  const {portal,bounds,...uncalibrated}=asset
  assert.ok(portal&&bounds)
  const old={...uncalibrated,bounds,name:'门洞',tags:['通行']}
  const solid=scene(old,{...piece,name:'门洞'})
  assert.equal(solid.obstacles.length,1)
  assert.equal(solid.world.assets[0].portal,undefined)
  assert.equal(route(solid,.25,1.8).route('a','b'),null)
  const legacy=scene(uncalibrated)
  assert.equal(legacy.obstacles.length,1)
  assert.ok(legacy.obstacles[0].round)
  for(const site of [
    scene(asset,{...piece,rotation:[1,37,0]}),scene(asset,{...piece,rotation:[0,15,-3]}),
    scene({...asset,bounds:{...bounds,low:-.04}}),scene({...asset,bounds:{...bounds,depth:0}}),
  ]){
    assert.deepEqual(site.obstacles,[propBox(site.objects[0],site.library.get(asset.id)!)])
  }
  assert.equal(scene(asset,{...piece,visible:false}).obstacles.length,0)
  assert.equal(scene(asset,{...piece,body:{kind:'prop',asset:asset.id,solid:false}}).obstacles.length,0)
})

test('声明必须能留下门垛与过梁，净宽按模型高度计，可以大于一倍高度',()=>{
  assert.ok(assetSchema.safeParse({...asset,portal:{width:1.25,height:.9}}).success)
  assert.equal(assetSchema.safeParse({...asset,bounds:undefined}).success,false)
  for(const portal of [{width:1.6,height:.8},{width:0,height:.8},{width:.5,height:1},
    {width:.5,height:-.1},{width:Infinity,height:.8},{width:.2,height:.4,offset:.2}]){
    assert.equal(assetSchema.safeParse({...asset,portal}).success,false)
  }
})
