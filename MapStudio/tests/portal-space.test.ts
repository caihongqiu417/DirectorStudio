import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,buildingSchema,nodeSchema,type Building,type Node,type XZ} from '../sdk/model.js'
import {entrySlabs,landing,landingHeight,opening,walls} from '../sdk/structure.js'
import {dist,horizontal,localXZ,v3,worldXZ} from '../sdk/geometry.js'
import {compile,walk} from '../sdk/compiler.js'
import {alignEntrance,doorPoint} from '../sdk/entrances.js'
import {readWorld,Session} from '../sdk/session.js'

function portal(patch:Partial<Building>={}){
  return buildingSchema.parse({kind:'building',frame:'portal',entry:'through',floorHeight:4.8,...patch})
}
function owner(body:Building,pose:Partial<Pick<Node,'rotation'|'scale'|'position'>>={}){
  return nodeSchema.parse({id:'gate',name:'门楼',body,...pose})
}
function near(a:number,b:number){assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b)}

test('one central span scales with frontage and height, independently of depth',()=>{
  for(const [width,floorHeight,clear,height] of [[2.4,2.7,1.11,1.9],[7,4.8,3.41,4],[12,7,5.91,6.2],[42,18,7.91,17.2]]){
    for(const depth of [1.2,6,39]){
      const b=portal({width,depth,floorHeight})
      const o=opening(b)
      assert.equal(o.count,1)
      near(o.width,clear+.09)
      near(o.clear,clear)
      near(o.lintelHalfHeight,.065)
      near(o.clearance,height)
      near(o.head-o.lintelHalfHeight-landing,height)
      for(const s of entrySlabs(b))assert.ok(s.width>0&&s.depth>0&&s.height>0)
      for(const w of walls(owner(b),b))assert.ok(w.half.every(h=>h>0)&&w.high>w.low)
    }
  }
})

test('mirrored treads, lintels, wall faces and the upper slab share the same scaled local section',()=>{
  for(const [floors,roof] of [[1,'open'],[1,'flat'],[3,'open']] as const){
    const b=portal({depth:8,porch:1.1,floors,roof})
    const n=owner(b,{position:[3,1.25,-5],rotation:[0,117,0],scale:[1.4,.75,1.2]})
    const [sx,sy,sz]=n.scale, base=n.position[1]
    const [floor,upper,lower,rearUpper,rearLower]=entrySlabs(b)
    assert.deepEqual(rearUpper,{...upper,z:-upper.z})
    assert.deepEqual(rearLower,{...lower,z:-lower.z})
    near(upper.width,3.81)
    near(lower.width,4.09)
    near(floor.top,.35)
    near(upper.top,.215)
    near(lower.top,.102)
    const strips=walls(n,b)
    const slab=strips.find(w=>dist(w.center,horizontal(n.position))<1e-7)
    if(floors===1&&roof==='open')assert.equal(slab,undefined)
    else near(slab!.low,base+5*sy)
    for(const sign of [-1,1]){
      for(const s of [floor,upper,lower]){
        const p=worldXZ(n,[0,sign*s.z])
        near(landingHeight(n,b,p)!,base+s.top*sy)
      }
      // The higher tread owns the overlapping part of each nose.
      const z=b.depth/2+b.porch
      near(landingHeight(n,b,worldXZ(n,[0,sign*(z+.22)]))!,base+floor.top*sy)
      near(landingHeight(n,b,worldXZ(n,[0,sign*(z+.60)]))!,base+upper.top*sy)
      assert.equal(landingHeight(n,b,worldXZ(n,[0,sign*(z+1.02)])),undefined)
      const facade=strips.filter(w=>Math.abs(localXZ(n,w.center)[1]-sign*b.depth/2)<1e-7)
      assert.equal(facade.length,3)
      for(const w of facade){
        near(w.half[1]*2,.42*sz)
        const x=Math.abs(localXZ(n,w.center)[0])
        if(x<1e-7){
          near(w.low-(base+floor.top*sy),4*sy)
          near(w.half[0]*2,3.41*sx)
        }else{
          near(x*sx-w.half[0],3.41*sx/2)
          near(x*sx+w.half[0],b.width*sx/2)
        }
      }
      const side=strips.find(w=>Math.abs(localXZ(n,w.center)[0]-sign*b.width/2)<1e-7)!
      near(side.half[0]*2,.42*sx)
      near(side.half[1]*2,b.depth*sz)
    }
  }
})

// Move an avatar in small world-space increments along the local door axis.
// Both the compiled support height and the obstacles take part in every step.
function cross(n:Node,sign:number,radius:number,height:number,step=.48){
  const site=compile(readWorld({...blank(),nodes:[n]}))
  const from=worldXZ(n,[0,sign*9]), to=worldXZ(n,[0,-sign*9])
  const ticks=Math.ceil(dist(from,to)/.05)
  let p=v3(from,site.ground.floor(from)), peak=p[1]
  for(let i=0;i<ticks;i++){
    p=walk(site,p,(to[0]-from[0])/ticks,(to[1]-from[1])/ticks,radius,step,{height})
    peak=Math.max(p[1],peak)
  }
  return {end:localXZ(n,horizontal(p))[1]*sign,peak,y:p[1]}
}
test('walk both ways with independently varied body diameter, height and step',()=>{
  const n=owner(portal())
  for(const sign of [-1,1]){
    const pass=cross(n,sign,1.70,3.99,.14)
    near(pass.end,-9)
    near(pass.peak,.35)
    near(pass.y,0)
    assert.ok(cross(n,sign,1.71,3.99).end>3)
    assert.ok(cross(n,sign,.28,4.01).end>3)
    assert.ok(cross(n,sign,.28,1.75,.13).end>3)
    for(const yaw of [37,-90,173]){
      const turned=owner(portal(),{position:[-2,0,9],rotation:[0,yaw,0],scale:[.65,1.25,.85]})
      const result=cross(turned,sign,1.10,4.99,.18)
      near(result.end,-9)
      near(result.peak,.35*1.25)
      assert.ok(cross(turned,sign,1.12,4.99).end>3)
      assert.ok(cross(turned,sign,.28,5.01).end>3)
    }
  }
})
test('front only stops at the rear wall and closed keeps a solid footprint',()=>{
  const front=owner(portal({entry:'front'}))
  const b=portal({entry:'closed'})
  const closed=owner(b)
  assert.equal(entrySlabs(portal({entry:'front'})).length,3)
  const exit=cross(front,1,.28,1.75)
  assert.ok(exit.end<0&&exit.end>-3)
  assert.ok(cross(front,-1,.28,1.75).end>3)
  for(const sign of [-1,1]){
    assert.ok(cross(closed,sign,.28,1.75).end>3)
    assert.ok(walls(closed,b).some(w=>w.center[1]===sign*b.depth/2&&w.half[0]===b.width/2&&w.low===0))
  }
  assert.throws(()=>doorPoint(front,'back'),/后门/)
  assert.throws(()=>doorPoint(closed,'front'),/前门/)
})

test('a linked point on the very edge of each actual outer tread still has support after rotation',()=>{
  for(const frame of ['portal','timber','glass','arch','beam'] as const){
    const b=portal({frame,depth:7.6})
    const slabs=entrySlabs(b)
    for(let yaw=0;yaw<360;yaw++){
      const n=owner(b,{rotation:[0,yaw,0],scale:[1.2,1.3,.72],position:[1.6,0,17.3]})
      for(const side of ['front','back'] as const){
        if(side==='back'&&frame!=='portal')continue // saved legacy stairs are front-only
        const p=doorPoint(n,side)
        near(landingHeight(n,b,p,slabs)!,1.3*.102)
        const outside=worldXZ(n,[0,(side==='front'?1:-1)*(b.depth/2+b.porch+1.01+1e-6)])
        assert.equal(landingHeight(n,b,outside,slabs),undefined)
      }
    }
  }
})

test('the two outer tread edges drive both linked ends in one reversible preview',()=>{
  const gate=owner(portal(),{position:[3,0,-2],rotation:[0,53,0],scale:[1.3,1,.9]})
  const roads=(['front','back'] as const).map(side=>{
    const start=worldXZ(gate,[0,side==='front'?18:-18])
    return alignEntrance(nodeSchema.parse({id:side,name:side,body:{kind:'path',door:{building:gate.id,side},points:[start,[0,0]]}}),gate)
  })
  const s=new Session({...blank(),nodes:[gate,...roads]})
  const before=s.world
  const next=owner(portal({depth:9,porch:1.2}),{position:[-1,0,2],rotation:[0,30,0],scale:[.6,1,1.1]})
  const move={op:'replace' as const,node:next}
  const p=s.propose([move])
  assert.deepEqual(p.diff.modified,['gate','front','back'])
  assert.equal(s.world,before)
  for(const road of roads){
    const updated=p.world.nodes.find(n=>n.id===road.id)!
    if(updated.body.kind!=='path'||road.body.kind!=='path')throw Error()
    assert.deepEqual(updated.body.points[0],road.body.points[0])
    const [x,z]=localXZ(next,worldXZ(updated,updated.body.points.at(-1)!))
    near(x,0)
    near(z,(road.id==='front'?1:-1)*(9/2+1.2+1.01))
  }
  s.discard(p.id)
  assert.equal(s.world,before)
  const after=s.approve(s.propose([move]).id)
  assert.deepEqual(readWorld(JSON.parse(JSON.stringify(after))),after)
  assert.equal(s.approve(s.undo().id),before)
  s.approve(s.propose([{op:'lock',id:'back',value:true}]).id)
  assert.throws(()=>s.propose([move]),/锁定/)
  assert.equal(s.preview,undefined)
})

test('a small portal receives a dimension-specific error before approval, even when closed',()=>{
  const s=new Session(blank())
  for(const entry of ['through','front','closed'] as const){
    const insert=(patch:Partial<Building>)=>s.propose([{op:'insert',node:owner(portal({...patch,entry}))}])
    assert.throws(()=>insert({width:2.39}),/面宽.*2\.4/)
    assert.throws(()=>insert({floorHeight:2.69}),/层高.*2\.7/)
    assert.equal(s.preview,undefined)
    s.discard(insert({width:2.4,floorHeight:2.7,depth:1.2}).id)
  }
  const tilted=owner(portal(),{rotation:[1,0,0]})
  assert.throws(()=>s.propose([{op:'insert',node:tilted}]),/水平/)
  assert.equal(s.world.nodes.length,0)
})
test('legacy documents keep their frame defaults, bay layout and original one-sided stairs',()=>{
  const old=readWorld({...blank(),nodes:[{id:'old',name:'旧屋',body:{kind:'building'}}]})
  const b=old.nodes[0].body
  if(b.kind!=='building')throw Error()
  assert.equal(b.frame,'timber')
  assert.equal(b.entry,'closed')
  const o=opening(b)
  assert.equal(o.count,3)
  near(o.width,7/3*.83)
  near(o.clear,7/3*.83-.09)
  near(o.head,2.93)
  near(o.clearance,2.515)
  for(const frame of ['timber','arch','beam','glass'] as const){
    const through:Building={...b,frame,entry:'through'}
    const lintels=walls(owner(through),through).filter(w=>Math.abs(w.center[1])===through.depth/2&&w.center[0]===0)
    assert.equal(lintels.length,2)
    for(const lintel of lintels)near(lintel.low,2.93-.065)
    const slabs=entrySlabs(through)
    assert.equal(slabs.length,3)
    near(slabs[1].width,3.3)
    near(slabs[2].z,4.11)
    assert.ok(slabs.every(s=>s.z>=0))
  }
  assert.doesNotThrow(()=>readWorld({...blank(),nodes:[owner({...b,width:1.2,floorHeight:1.8})]}))
})
