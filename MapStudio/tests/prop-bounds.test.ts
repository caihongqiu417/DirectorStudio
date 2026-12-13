import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {Box3,Euler,Quaternion,Vector3} from 'three'
import {assetSchema,blank,nodeSchema,type Node,type PropBounds,type XYZ} from '../sdk/model.js'
import {compile,separate,walk} from '../sdk/compiler.js'
import {propBox} from '../sdk/prop-bounds.js'
import {arrange,crosses,footprint} from '../sdk/layout.js'
import {library} from '../sdk/library.js'
import {deg,dist,horizontal,rotate,v3} from '../sdk/geometry.js'
import {buildNavigation} from '../sdk/navigation.js'
import {readExchange} from '../sdk/exchange.js'
import {readWorld,Session} from '../sdk/session.js'
import {settle} from '../sdk/support.js'

function near(a:number,b:number,tol=1e-8){assert.ok(Math.abs(a-b)<tol,a+' ≠ '+b)}
function prop(asset:string,variant?:number,height?:number){
  return nodeSchema.parse({id:'object',name:'物件',body:{kind:'prop',asset,variant,height}})
}
function upload(bounds?:PropBounds){
  return assetSchema.parse({id:'local',name:'道具',hash:'a'.repeat(64),source:'本机',license:'自制',
    height:1,radius:1.6,tags:[],...(bounds?{bounds}:{})})
}

test('published static variants are measured from the checked GLB bytes',
  {skip:!existsSync(new URL('../data/credits.json',import.meta.url))&&'离线 SDK 不含素材库'},async()=>{
    const {measureScan}=await import('../tools/measure-props.js')
    for(const item of library.filter(v=>v.source==='scan')){
      const measured=await measureScan(item)
      assert.equal(measured.length,item.variants?.length??1)
      assert.deepEqual(item.bounds,measured,item.id)
    }
  })

test('compiled local dimensions include the selected variant and authored support planes',()=>{
  for(const item of library.filter(v=>v.source==='scan')){
    assert.ok(item.bounds?.length,item.id)
    const all=item.bounds
    const nodes=all.map((_,i)=>({...prop(item.id,i+all.length),id:'variant_'+i}))
    const site=compile(readWorld({...blank(),nodes}))
    for(const [i,o] of site.obstacles.entries()){
      const b=all[i]
      assert.equal(o.round,false)
      near(o.half[0]*2,b.width*item.height)
      near(o.half[1]*2,b.depth*item.height)
      near(o.high,item.height)
      near(o.low,b.low*item.height)
    }
    assert.equal(site.obstacles.length,all.length)
    assert.deepEqual(propBox(prop(item.id),item),propBox(prop(item.id,0),item))
  }
  const cooling=compile(readWorld({...blank(),nodes:[prop('condenser')]})).obstacles[0]
  near(cooling.high,.608)
  near(cooling.low,-.32015,.001)
  const pipes=library.find(i=>i.id==='pipes')!
  assert.ok(propBox(prop(pipes.id,1),pipes)!.half[0]>3*propBox(prop(pipes.id,0),pipes)!.half[0])
})

test('tilt, nonuniform scale and a height override enclose all eight corners in the final yaw frame',()=>{
  const bounds={width:2.6,depth:.45,low:-.27}
  const asset=upload(bounds)
  const height=2.4
  const rotations:XYZ[]=[[0,0,0],[0,145,0],[90,17,0],[0,270,-90],[-172,-62,131],[45,91,57]]
  for(const rotation of rotations){
    const n:Node={...prop(asset.id,0,height),position:[12,3,-6],rotation,scale:[.8,1.4,1.8],snap:'absolute'}
    const site=compile(readWorld({...blank(),assets:[asset],nodes:[n]}))
    const o=site.obstacles[0],f=footprint(n,site.library)!
    assert.equal(o.yaw,rotation[1])
    assert.deepEqual(f,{center:o.center,half:o.half,yaw:o.yaw,entry:0})
    const q=new Quaternion().setFromEuler(new Euler(...rotation.map(v=>v*deg) as XYZ,'YXZ'))
    const extents=new Box3()
    for(const x of [-1,1])for(const z of [-1,1])for(const y of [bounds.low,1]){
      const corner=new Vector3(x*bounds.width/2,y,z*bounds.depth/2)
        .multiplyScalar(height).multiply(new Vector3(...n.scale)).applyQuaternion(q).add(new Vector3(...n.position))
      const [u,v]=rotate([corner.x-o.center[0],corner.z-o.center[1]],-o.yaw)
      extents.expandByPoint(new Vector3(u,corner.y,v))
    }
    near(extents.min.x,-o.half[0])
    near(extents.max.x,o.half[0])
    near(extents.min.z,-o.half[1])
    near(extents.max.z,o.half[1])
    near(extents.min.y,o.low)
    near(extents.max.y,o.high)
  }
})

test('the measured long side blocks an avatar while the shorter side frees a parallel route',()=>{
  const radius=.12
  for(const [asset,width,depth] of [['crate',1.723,.854],['generator',1.192,.821]] as const){
    for(const yaw of [0,90,180,-90]){
      const n:Node={...prop(asset),rotation:[0,yaw,0]}
      const site=compile(readWorld({...blank(),nodes:[n]}))
      near(site.obstacles[0].half[0]*2,width,.001)
      near(site.obstacles[0].half[1]*2,depth,.001)
      near(site.library.get(asset)!.radius,.48)
      // Both lines were on the opposite side of the old 0.48 m radius.
      for(const blocked of [true,false]){
        const p=(t:number)=>rotate(blocked?[.65,t]:[t,.575],yaw)
        const a=p(-2),b=p(2)
        const graph=buildNavigation(site,{worldId:site.world.id,markers:[{id:'a',at:a},{id:'b',at:b}],
          links:[{id:'link',from:'a',to:'b',twoWay:true}]},{mode:'links',radius})
        assert.equal(graph.route('a','b')===null,blocked)
        assert.equal(graph.route('b','a')===null,blocked)
        for(const [start,end] of [[a,b],[b,a]]){
          const stop=walk(site,v3(start),end[0]-start[0],end[1]-start[1],radius)
          assert.equal(dist(horizontal(stop),end)>1,blocked)
        }
      }
    }
  }
})

test('new project bounds survive review, discard, undo and reloading without changing legacy assets',()=>{
  const asset=upload({width:3,depth:.25,low:0})
  const n:Node={...prop(asset.id),scale:[1,2,3]}
  const s=new Session(blank())
  const draft=()=>s.propose([{op:'asset',asset},{op:'insert',node:n}])
  const p=draft()
  assert.equal(s.world.assets.length,0)
  assert.deepEqual(compile(p.world).obstacles[0].half,[1.5,.375])
  s.discard(p.id)
  assert.equal(s.world.assets.length,0)
  const world=s.approve(draft().id)
  const saved=readWorld(JSON.parse(JSON.stringify(world)))
  assert.deepEqual(saved.assets[0].bounds,asset.bounds)
  const doubled=readWorld({...saved,assets:[{...asset,height:2,radius:asset.radius*2}]})
  assert.deepEqual(compile(doubled).obstacles[0].half,[3,.75])
  assert.equal(s.approve(s.undo().id).assets.length,0)
  const legacy=readWorld({...saved,assets:[upload()]})
  const before=JSON.stringify(legacy)
  const o=compile(legacy).obstacles[0]
  assert.ok(o.round)
  near(o.half[0],3*asset.radius)
  assert.equal(JSON.stringify(legacy),before)
  assert.equal('bounds' in legacy.assets[0],false)
  for(const bounds of [{width:-1,depth:1,low:0},{width:0,depth:0,low:0},{width:1,depth:1,low:1}])
    assert.throws(()=>upload(bounds))
  assert.equal(compile(readWorld({...blank(),nodes:[prop('pine')]})).obstacles[0].round,true)
  const disabled={...n,body:{kind:'prop',asset:asset.id,solid:false}}
  assert.equal(compile(readWorld({...saved,nodes:[disabled]})).obstacles.length,0)
})

test('arrangement preserves a tilted pivot and resolves an overlap using its measured rectangle',()=>{
  const asset=upload({width:3,depth:.4,low:0})
  const n:Node={...prop('local'),position:[1,0,-2],rotation:[33,68,24]}
  const site=compile(readWorld({...blank(),assets:[asset]}))
  const moved=(existing:Node[])=>arrange({...site.world,nodes:existing},site.library,
    [{node:n,yawExplicit:true,allowWater:false}]).points.get(n.id)!
  const initial=moved([])
  near(dist(horizontal(initial.position),horizontal(n.position)),0)
  const blocker={...n,id:'stationary'}
  const free=moved([blocker])
  assert.equal(crosses(footprint(free,site.library)!,footprint(blocker,site.library)!),false)
})

test('an upright placement tests both spans without enlarging its support radius',()=>{
  function placement(x:number,z:number){
    const world=readWorld({...blank(),nodes:[{id:'other',name:'邻物',position:[x,0,z],
      body:{kind:'shape',width:.2,depth:.2,height:1}}]})
    const site=compile(world)
    const item=site.library.get('crate')!
    near(item.radius,.48)
    const result=settle(site,{point:[0,0,0]},item)
    const n={...prop(item.id),position:result.point}
    assert.equal(crosses(footprint(n,site.library)!,footprint(world.nodes[0],site.library)!),false)
    return result.shift
  }
  assert.ok(placement(.80,0)>0)
  near(placement(0,.56),0)
})

test('path followers use their evaluated yaw and centre, including a preview of the moved path',()=>{
  const road=nodeSchema.parse({id:'route',name:'路',body:{kind:'path',points:[[-8,0],[8,0]],width:3}})
  const linked={...prop('crate'),anchor:{path:road.id,side:3,t:.5,face:true}}
  const s=new Session({...blank(),nodes:[road,linked]})
  const preview=s.propose([{op:'replace',node:{...road,position:[4,0,1],rotation:[0,52,0]}}])
  const before=compile(s.world),after=compile(preview.world)
  for(const site of [before,after]){
    const n=site.byId.get(linked.id)!,o=site.obstacles[0]
    assert.deepEqual(o.center,horizontal(n.position))
    near(o.yaw,n.rotation[1])
    near(o.half[0],.86158,.0001)
    near(o.half[1],.42695,.0001)
  }
  assert.notDeepEqual(after.obstacles[0].center,before.obstacles[0].center)
  near(after.obstacles[0].yaw-before.obstacles[0].yaw,52)
  s.discard(preview.id)
  assert.deepEqual(compile(s.world).obstacles,before.obstacles)
})

test('a promoted scatter instance retains its exact measured variant and world pose',()=>{
  const scatter=nodeSchema.parse({id:'parts',name:'散布零件',body:{kind:'scatter',assets:['pipes'],
    area:[[-16,-16],[-16,16],[16,16],[16,-16]],density:10,spacing:2}})
  const s=new Session({...blank(),nodes:[scatter]})
  const site=compile(s.world)
  const sample=site.objects.find(n=>n.body.kind==='prop'&&n.body.variant===1)!
  const original=site.obstacles.find(o=>o.id===sample.id)!
  assert.ok(!original.round)
  near(original.half[0]*2,.81983*sample.scale[0],.0001)
  const {ops,promoted}=separate(site,[sample.id])
  const next=compile(s.propose(ops).world)
  const id=promoted.get(sample.id)!.id
  assert.deepEqual(next.obstacles.find(o=>o.id===id),{...original,id})
  assert.ok(!next.byId.has(sample.id))
})

test('the existing exchange obstacle record retains measured offsets and vertical range',()=>{
  const n:Node={...prop('generator'),position:[11,3,-7],rotation:[17,59,42],scale:[2,1,.75]}
  const world=readWorld({...blank(),nodes:[n]})
  const {obstacles}=compile(world)
  const hash='0'.repeat(64),{id,title,terrain,sky,cameras}=world
  const q=new Quaternion().setFromEuler(new Euler(...n.rotation.map(v=>v*deg) as XYZ,'YXZ'))
  const exchange=readExchange(JSON.parse(JSON.stringify({
    format:'zaojing/exchange@1',coordinates:'RH_Y_UP_METRES_XYZW',id,title,terrain,sky,cameras,
    worldSHA256:hash,creditsSHA256:hash,sun:{toward:[0,1,0],color:[1,1,1],intensity:1},notes:[],obstacles,
    meshes:[{hash,bytes:512,min:[-1,0,-1],max:[1,2,1],triangles:12,materials:1}],
    nodes:[{id:n.id,sourceId:n.id,name:n.name,group:'',note:'',locked:false,kind:'prop',
      translation:n.position,rotation:q.toArray(),scale:n.scale,mesh:hash,collision:'solid'}],
  })))
  assert.deepEqual(exchange.obstacles,obstacles)
  assert.notDeepEqual(exchange.obstacles[0].center,horizontal(n.position))
})
