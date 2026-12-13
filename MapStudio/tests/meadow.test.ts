import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { blank, compile, entrySlabs, localXZ, readWorld, Session, type Compiled, type World, type XZ } from '../sdk/index.js'
import { Palette, TextureBank } from '../renderer/kit.js'
import { meadow, terrain } from '../renderer/landscape.js'

// Node has neither a canvas nor FileReader. Supply only the interfaces used by
// the empty texture bank and binary exporter. All geometry is production code.
function terrainMesh(site:Compiled){
  const palette=new Palette(site.world,new TextureBank())
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document')
  const ctx={translate(){},scale(){},fillRect(){},getImageData(){return {data:new Uint8ClampedArray()}}}
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({getContext:()=>ctx})}})
  try{return terrain(site,palette).mesh.geometry}
  finally{
    if(previous)Object.defineProperty(globalThis,'document',previous)
    else Reflect.deleteProperty(globalThis,'document')
    palette.dispose()
  }
}

async function staticExport(mesh:ReturnType<typeof meadow>){
  const geo=mesh.geometry.clone()
  geo.deleteAttribute('sway')
  const scene=new T.Scene()
  scene.add(new T.Mesh(geo,mesh.material))
  const previous=Object.getOwnPropertyDescriptor(globalThis,'FileReader')
  class Reader {
    result?:ArrayBuffer
    onloadend?:()=>void
    async readAsArrayBuffer(blob:Blob){this.result=await blob.arrayBuffer();this.onloadend?.()}
  }
  Object.defineProperty(globalThis,'FileReader',{configurable:true,value:Reader})
  try{
    const binary=await new GLTFExporter().parseAsync(scene,{binary:true})
    assert.ok(binary instanceof ArrayBuffer)
    const bytes=Buffer.from(binary)
    const header=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString('utf8'))
    const primitive=header.meshes[0].primitives[0]
    assert.equal(header.nodes.length,1)
    assert.equal(header.meshes.length,1)
    assert.equal(header.accessors[primitive.indices].count,geo.index!.count)
    assert.deepEqual(Object.keys(primitive.attributes).sort(),['COLOR_0','NORMAL','POSITION'])
    assert.ok(!header.extensionsUsed?.includes('EXT_mesh_gpu_instancing'))
    return bytes.length
  }finally{
    if(previous)Object.defineProperty(globalThis,'FileReader',previous)
    else Reflect.deleteProperty(globalThis,'FileReader')
    geo.dispose()
  }
}

async function measure(world:World){
  const site=compile(world)
  const tile=terrainMesh(site)
  const bvh=new MeshBVH(tile)
  const ray=new T.Ray(new T.Vector3(),new T.Vector3(0,-1,0))
  const mesh=meadow(site,{value:0},tile)
  const geom=mesh.geometry
  const {position:p,sway:f}=geom.attributes
  assert.ok(mesh.userData.detail&&p.count>0)
  const program={uniforms:{},vertexShader:'',fragmentShader:''} as T.WebGLProgramParametersWithUniforms
  mesh.material.onBeforeCompile(program,{} as T.WebGLRenderer)
  const data=(program.uniforms.roots.value as T.DataTexture).image.data
  assert.ok(data instanceof Float32Array)
  const buildings=site.objects.flatMap(n=>n.body.kind==='building'?[{n,slabs:entrySlabs(n.body)}]:[])
  const roads=[...site.ground.roads.values()].filter(r=>r.node.visible)
  const layers=geom.instanceCount
  let samples=0, floating=0, uncorrected=0, maxGap=-Infinity, clearance=Infinity
  for(let i=0;i<p.count;i++){
    const cx=f.getY(i),cz=f.getZ(i),part=f.getW(i),rx=p.getX(i)-cx,rz=p.getZ(i)-cz
    const first=Math.floor(part/3)*(layers-1)*4
    // Cover all rotations, radial scatter, curvature (0.13) and peak wind
    // displacement (sqrt(0.277^2 + 0.042^2) < 0.281), including the tips.
    const reach=Math.hypot(rx,rz)+(data[first+3]%1)+f.getX(i)*.411
    const centre:XZ=[cx,cz]
    for(const r of roads)clearance=Math.min(clearance,r.curve.nearest(centre).distance-r.width/2-reach)
    for(const {n,slabs} of buildings){
      const [u,v]=localXZ(n,centre)
      for(const slab of slabs){
        const x=(Math.abs(u)-slab.width/2)*n.scale[0]
        const z=(Math.abs(v-slab.z)-slab.depth/2)*n.scale[2]
        clearance=Math.min(clearance,Math.max(x,z)-reach)
      }
    }
    if(f.getX(i)!==0)continue
    // Reconstruct only the stationary roots using the submitted uniforms.
    // Validate against a ray-triangle intersection independent of sampling.
    for(let layer=0;layer<layers;layer++){
      const slot=first+4*(layer-1)
      const phase=layer?Math.floor(data[slot+3])*6.283185/256:0
      const angle=layer*2.39996+phase,turn=.73*angle
      const r=layer?(data[slot+3]%1)*Math.sqrt(.2*layer):0
      const x=cx+Math.cos(turn)*rx-Math.sin(turn)*rz+Math.cos(angle)*r
      const z=cz+Math.sin(turn)*rx+Math.cos(turn)*rz+Math.sin(angle)*r
      ray.origin.set(x,1000000,z)
      const hit=bvh.raycastFirst(ray,T.DoubleSide)
      assert.ok(hit)
      const gap=p.getY(i)+(layer?data[slot+part%3]:0)-hit.point.y
      maxGap=Math.max(maxGap,gap)
      if(gap>.001)floating++
      if(p.getY(i)-(layer?.025:0)-hit.point.y>.001)uncorrected++
      samples++
    }
  }
  assert.equal(floating,0)
  assert.ok(clearance>=0)
  assert.ok(samples>0&&layers>1)
  const result={vertices:p.count,triangles:geom.index!.count/3,layers,samples,floating,uncorrected,maxGap,
    clearance:Number.isFinite(clearance)?clearance:null,lookupBytes:data.byteLength,staticGLBBytes:await staticExport(mesh)}
  tile.dispose();geom.dispose();mesh.material.dispose()
  return result
}

const empty=blank('坡面',347,'slope')
test('grass is anchored on sloping triangles and clear of rotated streets, stairs and scaled porches',async t=>{
  const s=new Session(empty)
  const draft=s.propose([
    {op:'terrain',values:{form:'hills',relief:16,span:32,cover:1}},
    {op:'insert',node:{id:'road',name:'路',position:[0,0,1],rotation:[0,40,0],
      body:{kind:'path',points:[[-16,0],[0,2],[16,-1]],width:2.6}}},
    {op:'insert',node:{id:'h',name:'房',position:[-5,0,-4],rotation:[0,35,0],scale:[1.35,1,1.2],
      body:{kind:'building',width:5,depth:4,porch:1}}},
    {op:'insert',node:{id:'steps',name:'阶梯',position:[1,0,6],
      body:{kind:'path',points:[[-10,0],[10,0]],use:'stairs'}}},
  ])
  const result=await measure(draft.world)
  t.diagnostic(JSON.stringify(result))
  assert.ok(result.uncorrected>0)
  assert.equal(s.world.nodes.length,0)
})

test('the same height lookup works at a different coastal scale',async t=>{
  const result=await measure({...empty,terrain:{...empty.terrain,span:67.4,cover:.7,form:'shore',relief:4,water:-.9}})
  t.diagnostic(JSON.stringify(result))
  assert.ok(result.uncorrected>0)
})

test('reducing cover preserves surviving roots and keeps the same terrain and collision model',()=>{
  const roots=(cover:number)=>{
    const site=compile({...empty,terrain:{...empty.terrain,span:16,cover}})
    const mesh=meadow(site,{value:0})
    const {position:p,sway:f}=mesh.geometry.attributes
    const set=new Set<string>()
    for(let i=0;i<p.count;i++)if(f.getX(i)===0)set.add([p.getX(i),p.getY(i),p.getZ(i)].join(','))
    assert.equal(site.obstacles.length,0)
    assert.equal(site.ground.height([0,0]),0)
    mesh.geometry.dispose();mesh.material.dispose()
    return set
  }
  const dense=roots(1),sparse=roots(.25)
  assert.ok(sparse.size>0&&sparse.size<dense.size)
  for(const key of sparse)assert.ok(dense.has(key))
  assert.equal(roots(0).size,0)
})

const path=process.env.MAP_MEADOW_WORLD
if(path)test('verify roots and the static grass GLB on an external world or exchange bundle',async t=>{
  const bytes=readFileSync(path)
  const doc=path.toLowerCase().endsWith('.zip')?unzipSync(bytes,{filter:f=>f.name==='world.json'})['world.json']:bytes
  assert.ok(doc,'Missing world.json in exchange archive')
  const world=readWorld(JSON.parse(new TextDecoder().decode(doc)))
  t.diagnostic(JSON.stringify(await measure(world)))
})
