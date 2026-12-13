import assert from 'node:assert/strict'
import {Group,Mesh,Raycaster,Vector3} from 'three'
import {primitive} from '../../renderer/routes.js'
import {Palette,TextureBank} from '../../renderer/kit.js'
import {AssemblyBook,add,buildAssembly,compileAssembly,place,prismOf,sectionsAt,type Recipe} from '../../sdk/assembly-query.js'
import {blank,bounds,deg,dist,edgeDistance,horizontal,inside,mid,polygonArea,rect,rotate,walk,v3,type Node,type XZ} from '../../sdk/index.js'
import {makeMass,massLevels,deckThickness,type Mass,type Access} from './mass.js'
import {RoofBook,standard} from './roof.js'
import {left,sub,unit} from './pitches.js'
import {makeCourt} from './court.js'
import {spireCount} from './curve.js'

// These tests leave the shaft empty so a ray can verify there are no hidden
// floors or roofs blocking the route. Stair traversal belongs to the stair test.
function jointTest(r:Recipe,mass:Mass,hole:XZ[]){
  const opt={...standard,kind:'flat' as const}
  const slabs=makeCourt(r,opt,200,[hole]).filter(n=>/_roof_(plate|base)/.test(n.id))
  function footprint(n:Node){
    assert(n.body.kind==='shape'&&n.body.area)
    const center=rotate(sub(horizontal(n.position),horizontal(r.sketch.origin)),-r.sketch.yaw)
    return n.body.area.map(([x,z])=>add(center,rotate([x*n.scale[0],z*n.scale[2]],n.rotation[1]-r.sketch.yaw)))
  }
  const before=slabs.reduce((sum,n)=>sum+polygonArea(footprint(n)),0)
  // Derive an actual shared edge of the triangulated ceiling in this pose.
  // Place one full side of the shaft on it, then shift by microns and mm.
  for(const slab of slabs){
    const p=footprint(slab)
    for(const [i,a] of p.entries()){
      const b=p[(i+1)%p.length],along=unit(a,b),normal=left(along)
      if(!slabs.some(n=>n!==slab&&edgeDistance(a,footprint(n))<1e-6&&edgeDistance(b,footprint(n))<1e-6))continue
      for(let k=1;k<10;k++){
        const c=mid(a,b,k/10)
        const points=(offset:number)=>rect([0,.65+offset],2,1.3).map(([x,z])=>add(add(c,along,x),normal,z))
        if(!points(0).every(q=>inside(q,mass.points)&&edgeDistance(q,mass.points)>.45))continue
        const cases=[]
        for(const shift of [0,-.002,.002,-1e-6,1e-6]){
          const opening=points(shift)
          const nodes=makeMass(r,opt,200,[mass],[hole],[{id:1,opening}])
          const plates=nodes.filter(n=>n.name==='楼板')
          const error=Math.abs(before-polygonArea(opening)-plates.reduce((sum,n)=>sum+polygonArea(footprint(n)),0))
          assert(error<1e-5,'楼板净面积变化 '+error)
          assert.equal(plates.filter(n=>n.id.endsWith('_roof_base')).length,1)
          const prisms=plates.map(n=>prismOf(n,{id:n.id,overhead:false,walkable:true}))
          for(const [offset,hit] of [[.001,false],[-.001,true]] as const){
            const q=place(r.sketch,add(c,normal,shift+offset))
            assert.equal(prisms.some(p=>sectionsAt(p,q).length),hit,'梯井口两侧没有分开')
          }
          cases.push({shift,error,plates:plates.length})
        }
        return cases
      }
    }
  }
  throw Error('未找到符合测试的楼板接缝。')
}
const results=[],joints=[]
for(const kind of ['flat','hip','gable','dome','vault','swept','spire'] as const)
for(const flip of [false,true]){
  const world=blank(),book=new RoofBook(world),site=compileAssembly(book)
  const p=([x,z]:XZ):XZ=>flip?[-.9*x,.9*z]:[x,z]
  const ring=(x:number,z:number,w:number,d:number)=>rect([x,z],w,d).map(p)
  const built=buildAssembly(site,{points:ring(0,0,24,18),closed:true,origin:flip?[15,0,-8]:[0,0,0],yaw:flip?38:0},
    {kind:'wall',height:3.2,thickness:.24,roof:false,openings:[{edge:'p2',t:.5,width:1.7,height:2.3}]})
  const r=built.recipe,id=r.id
  const input={...standard,kind,pitch:16}
  const masses:Mass[]=[
    {points:ring(-5,0,10,12),height:6.4,kind:'flat'},
    {points:ring(-5,0,6,7),height:3.3,kind},
    {points:ring(6,4,5,4),height:5,kind:'gable'}
  ]
  const holes=flip?[ring(5,-4,5,5)]:[]
  const access:Access[]=[
    {id:1,opening:ring(-8.6,0,1.45,4)},
    {id:2,opening:ring(-6.3,0,1.3,3.5),entry:{edge:2,t:.5,width:1.6}}
  ]
  const levels=massLevels(r,input,masses,holes)
  assert.deepEqual(levels.map(l=>l.parent),[-1,0,1,0])
  const nodes=makeMass(r,input,world.terrain.span,masses,holes,access)
  if(kind==='spire'&&!flip){
    const cap:Mass={kind:'flat',points:ring(0,0,6,6),height:9}
    assert.equal(spireCount(makeMass(r,input,200,[cap]),id),0)
    assert.equal(spireCount(makeMass(r,input,200,[{...cap,points:ring(0,5,6,4)}]),id),1)
  }
  assert(nodes.filter(n=>n.id.includes('_roof_tower')).length===1)
  assert(nodes.filter(n=>n.id.includes('_roof_upperwall')).length===9)
  assert(nodes.filter(n=>n.id.endsWith('_roof_base')).length===1)
  assert(nodes.filter(n=>n.id.includes('_roof_upperlintel')).length===1)
  const group=new Group(),pal=new Palette(world,new TextureBank())
  for(const n of nodes){
    n.note='sketch-roof@1/'+id
    assert(n.body.kind==='shape')
    const g=primitive(n.body,pal)
    g.position.fromArray(n.position);g.scale.fromArray(n.scale)
    g.rotation.set(0,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ')
    g.name=n.id
    group.add(g)
  }
  group.updateMatrixWorld(true)
  const result={...built,ops:[...built.ops,...nodes.map(node=>({op:'insert' as const,node}))],nodes:[...built.nodes,...nodes]}
  const draft=book.stage(result,'楼板留口')
  assert.equal(book.session.world.nodes.length,0)
  book.session.approve(draft.id)
  const {manifest,world:doc}=book.save()
  const after=compileAssembly(new AssemblyBook(doc,manifest))
  let samples=0
  for(const item of access){
    const box=bounds(item.opening),level=levels[item.id]
    assert(Math.abs(level.bottom-levels[level.parent].plate)<1e-7)
    for(let i=0;i<6;i++)for(let j=0;j<7;j++){
      const q=place(r.sketch,[box.left+box.width*(i+.5)/6,box.top+box.depth*(j+.5)/7])
      const [x,z]=q,origin=level.bottom-deckThickness-.10
      const hits=new Raycaster(new Vector3(x,origin,z),new Vector3(0,1,0),0,2).intersectObject(group,true)
      assert.equal(hits.length,0,'梯井有几何阻挡 '+JSON.stringify([kind,flip,item.id,x,z]))
      const gaps=after.sections!.flatMap(section=>section.at(q)).filter(k=>k.high>=origin&&k.low<=origin+2)
      assert(!gaps.length,'梯井有碰撞阻挡')
      samples++
    }
  }
  const local=(x:number,z:number)=>place(r.sketch,p([x,z]))
  for(const [x,z,k] of [[-3,0,2],[-1.2,0,1]]){
    const floor=levels[k].bottom,space=after.ground.walkSpace(local(x,z),floor,.4)
    assert(Math.abs(space.floor-floor)<1e-6,JSON.stringify([x,z,k,floor,space]))
    assert(space.ceiling-space.floor>=1.8)
  }
  const move=(start:XZ,end:XZ,y:number)=>{
    const pos=walk(after,v3(start,y),end[0]-start[0],end[1]-start[1],.28,.4,{height:1.75})
    return {error:dist(end,horizontal(pos)),y:pos[1]}
  }
  const from=local(-5,2.4),to=local(-5,4.7)
  const go=move(from,to,levels[2].bottom)
  const back=move(to,from,go.y)
  const blocked=move(local(-3.4,2.4),local(-3.4,4.7),levels[2].bottom)
  assert(go.error<1e-6&&back.error<1e-6&&blocked.error>.4,JSON.stringify({go,back,blocked}))
  results.push({kind,flip,samples,go,back,blocked,nodes:nodes.length})
  assert.throws(()=>makeMass(r,input,world.terrain.span,masses,holes,[access[1]]),/先打通/)
  assert.throws(()=>makeMass(r,input,world.terrain.span,masses,holes,[{id:1,opening:ring(-10,2,3,3)}]),/压到了/)
  assert.throws(()=>makeMass(r,input,world.terrain.span,[{...masses[0],height:1.94}],holes,[access[0]]),/太低/)
  if(kind==='flat')joints.push(...jointTest(r,masses[0],ring(5,-4,5,5)))
  group.traverse(m=>{if(m instanceof Mesh)m.geometry.dispose()});pal.dispose()
  book.session.approve(book.session.undo().id)
  assert(!book.session.world.nodes.length)
  book.session.approve(book.session.redo().id)
  assert.deepEqual(book.save(),{manifest,world:doc})
}
console.log(JSON.stringify({cases:results.length,shafts:results.length*2,clearRays:results.reduce((s,r)=>s+r.samples,0),joints,results},null,2))
