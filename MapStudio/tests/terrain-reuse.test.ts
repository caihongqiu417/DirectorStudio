import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { blank, nodeSchema, type World } from '../sdk/model.js'
import { compile } from '../sdk/compiler.js'
import { Palette, TextureBank, disposeGeometry } from '../renderer/kit.js'
import { TerrainCache, terrain } from '../renderer/landscape.js'

// Exercise real scene construction and raycast acceleration without a GPU,
// asset downloads or a browser. Only image loading and canvas pixels are inert.
const documentBefore=Object.getOwnPropertyDescriptor(globalThis,'document')
Object.defineProperty(globalThis,'document',{configurable:true,value:{
  createElementNS:()=>({addEventListener(){},removeEventListener(){}}),
  createElement:()=>({getContext:()=>({
    translate(){},scale(){},fillRect(){},getImageData:()=>({data:new Uint8Array(4)}),
  })}),
}})
after(()=>{
  if(documentBefore)Object.defineProperty(globalThis,'document',documentBefore)
  else Reflect.deleteProperty(globalThis,'document')
})
const {buildView,Cache}=await import('../renderer/set.js')
function sceneCache(){
  const cache=new Cache()
  cache.maps.load=async()=>undefined
  cache.skies.get=async()=>new T.DataTexture()
  return cache
}
function world(){
  const w=blank('山坡',38,'terrain')
  w.terrain={...w.terrain,span:20,form:'hills',relief:2}
  return w
}

test('14 placements share the sampled grid and BVH, with separate materials, grass and preview state',async()=>{
  const cache=sceneCache(),w=world()
  w.terrain.cover=.3
  const original=await buildView(compile(w),cache,new Map())
  const mesh=original.land.mesh,geo=mesh.geometry,tree=geo.boundsTree
  assert.ok(tree)
  let disposed=0
  geo.addEventListener('dispose',()=>disposed++)
  const next=structuredClone(w)
  next.sky.season='autumn';next.sky.wet=.8
  for(let i=0;i<14;i++){
    next.nodes.push(nodeSchema.parse({id:'p'+i,name:'花',position:[i-7,0,1],body:{kind:'prop',asset:'poppy'}}))
    const view=await buildView(compile(structuredClone(next)),cache,new Map())
    assert.equal(view.models.length,i+1)
    assert.equal(view.land.mesh.geometry,geo)
    assert.equal(view.land.mesh.geometry.boundsTree,tree)
    assert.notEqual(view.land.mesh,mesh)
    assert.notEqual(view.land.mesh.material,mesh.material)
    assert.notEqual(view.land.mesh.material.roughness,mesh.material.roughness)
    assert.notEqual(view.land.uniforms.soilMaps.value,original.land.uniforms.soilMaps.value)
    assert.ok(!view.land.uniforms.grassDry.value.equals(original.land.uniforms.grassDry.value))
    const grass=(root:T.Group)=>root.children.find(m=>m.userData.detail) as T.Mesh
    assert.notEqual(grass(view.root).geometry,grass(original.root).geometry)
    const previewMaterial=view.land.mesh.material
    view.setPass('block')
    assert.notEqual(view.land.mesh.material,previewMaterial)
    assert.equal(mesh.material.name,'地貌')
    view.dispose();view.dispose()
    assert.equal(disposed,0)
  }
  original.dispose()
  assert.equal(disposed,0)
  cache.dispose()
  assert.equal(disposed,1)
})

test('seed, terrain, ordered strokes, material layers, paths, foundations and horizon invalidate the grid',()=>{
  const w=world()
  const area=[[-4,-4],[4,-4],[4,4],[-4,4]]
  const road=nodeSchema.parse({id:'lane',name:'路',body:{kind:'path',points:[[-9,0],[9,0]],border:false}})
  const house=nodeSchema.parse({id:'hut',name:'屋',anchor:{path:'lane',t:.5,side:4},body:{kind:'building'}})
  const brush=nodeSchema.parse({id:'ink',name:'面',body:{kind:'patch',area,mode:'paint',surface:'slate'}})
  const level=nodeSchema.parse({id:'pad',name:'台',body:{kind:'patch',area,mode:'level',amount:.75}})
  const cache=new TerrainCache(),bank=new TextureBank()
  let previous:T.BufferGeometry|undefined
  function check(label:string,outer=false){
    const pal=new Palette(w,bank),site=compile(w)
    const land=terrain(site,pal,outer,cache)
    const geo=land.mesh.geometry
    assert.notEqual(geo,previous,label)
    previous=geo
    const fresh=new Palette(w,bank)
    const expected=terrain(site,fresh,outer)
    assert.deepEqual(land.ids,expected.ids)
    for(const [name,attribute] of Object.entries(expected.mesh.geometry.attributes))
      assert.deepEqual(geo.attributes[name].array,attribute.array,label+' '+name)
    assert.deepEqual(geo.index!.array,expected.mesh.geometry.index!.array)
    disposeGeometry(expected.mesh)
    fresh.dispose();pal.dispose()
  }
  w.nodes.push(road)
  assert.ok(road.body.kind==='path'&&brush.body.kind==='patch')
  check('initial')
  road.body.gradeLimit=.18;check('graded road')
  delete road.body.gradeLimit
  w.nodes.push(house,brush,level)
  check('foundations and patches')
  w.seed++;check('seed')
  w.terrain.span=22;check('span')
  w.terrain.ground='sand';check('soil')
  w.terrain.water=.1;check('water')
  w.terrain.gradeEntries=false;check('entries')
  house.rotation[1]+=30;check('rotation')
  house.anchor!.t=.7;check('anchor')
  road.body.border=true;check('verge')
  road.visible=false;check('hidden path')
  road.body.points[0][1]=-3;check('hidden guide moved')
  brush.body.surface='mud';check('paint')
  w.nodes.reverse();check('stroke order')
  level.position[1]+=.25;check('level')
  check('outer horizon',true)
  cache.dispose();bank.dispose()
})

test('eviction, blank views and shutdown release the last reference exactly once',async()=>{
  const cache=sceneCache(),w=world()
  const load=(doc:World,draft=false)=>buildView(compile(doc),cache,new Map(),draft)
  const a=await load(w),b=await load(structuredClone(w))
  const geo=a.land.mesh.geometry
  let dropped=0,gridDropped=0
  geo.addEventListener('dispose',()=>dropped++)
  const grid=await load(w,true)
  assert.ok(grid.land.mesh.geometry.attributes.position.count<geo.attributes.position.count)
  grid.land.mesh.geometry.addEventListener('dispose',()=>gridDropped++)
  const c=await load(w)
  assert.notEqual(c.land.mesh.geometry,geo)
  assert.equal(dropped,0)
  a.dispose();a.dispose()
  assert.equal(dropped,0)
  assert.ok(b.land.mesh.geometry.boundsTree)
  b.dispose()
  assert.equal(dropped,1)
  assert.ok(!geo.boundsTree)
  grid.dispose()
  assert.equal(gridDropped,1)
  let lastDropped=0
  c.land.mesh.geometry.addEventListener('dispose',()=>lastDropped++)
  const pending=load(w)
  cache.dispose()
  assert.equal(lastDropped,0)
  c.dispose()
  assert.equal(lastDropped,1)
  const late=await pending
  assert.ok(!late.land.mesh.geometry.userData.shared)
  let lateDropped=0
  late.land.mesh.geometry.addEventListener('dispose',()=>lateDropped++)
  late.dispose()
  assert.equal(lateDropped,1)
})

test('failed scene construction releases the candidate reference',async()=>{
  const w=world(),cache=sceneCache()
  w.nodes.push(nodeSchema.parse({id:'road',name:'路',body:{kind:'path',points:[[-8,0],[8,0]]}}))
  const original=await buildView(compile(w),cache,new Map())
  let disposed=0
  original.land.mesh.geometry.addEventListener('dispose',()=>disposed++)
  const broken=compile(structuredClone(w))
  broken.ground.roads.clear() // Fail ribbon construction after acquiring the terrain.
  await assert.rejects(buildView(broken,cache,new Map()),TypeError)
  cache.dispose()
  assert.equal(disposed,0)
  original.dispose()
  assert.equal(disposed,1)
})
