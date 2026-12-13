/** Verify an actual browser download. A clean output directory will receive
 * the reviewed, whitelisted files plus a new Director package. */
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {strFromU8,unzipSync} from 'fflate'
import {compile,readWorld,readExchange,meshPath,hash} from '../dist/sdk/index.js'
import {pack} from '../adapters/director/pack.mjs'
import {MeshBVH} from 'three-mesh-bvh'
import {BufferGeometry,BufferAttribute,Color,Vector3,Quaternion,Matrix4,Euler,Ray,DoubleSide} from 'three'
import assert from 'node:assert/strict'

const [input,folder,original]=process.argv.slice(2)
assert.ok(input&&folder,'node tests/flora-exchange.mjs <exchange.zip> <new-directory> [world.zaojing]')
const json=bytes=>JSON.parse(strFromU8(bytes))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const files=unzipSync(await readFile(input))
const manifest=readExchange(json(files['manifest.json'])),world=readWorld(json(files['world.json']))
if(original)assert.deepEqual(readWorld(json(unzipSync(await readFile(original))['world.json'])),world)
assert.equal(manifest.id,world.id)
const site=compile(world),credits=json(files['credits.json'])
const rows=[],models=new Map(),keys=new Map(),counts={}
const checks={input,id:world.id,nodes:manifest.nodes.length,meshes:manifest.meshes.length,counts}
const positions=new Map(manifest.nodes.map(n=>[n.id,n]))
assert.equal(positions.size,manifest.nodes.length,'duplicate exchange IDs')
const eq=(x,y,tolerance=1e-5)=>assert.ok(Math.abs(x-y)<tolerance,x+' / '+y)
function primitive(n){
  const data=Buffer.from(files[meshPath(n.mesh)]),size=data.readUInt32LE(12)
  assert.equal(data.toString('ascii',0,4),'glTF')
  const glb=json(data.subarray(20,20+size)),bin=data.subarray(28+size)
  assert.deepEqual(glb.nodes,[{mesh:0}])
  assert.equal(glb.meshes[0].primitives.length,1)
  const p=glb.meshes[0].primitives[0]
  assert.equal(p.mode??4,4)
  function array(index,channels){
    const a=glb.accessors[index],v=glb.bufferViews[a.bufferView]
    const ctor=({5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array})[a.componentType]
    assert.ok(ctor&&(!v.byteStride||v.byteStride===ctor.BYTES_PER_ELEMENT*channels)&&v.buffer===0&&!a.sparse)
    return new BufferAttribute(new ctor(bin.buffer,bin.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),a.count*channels).slice(),channels,a.normalized)
  }
  const pos=array(p.attributes.POSITION,3),indices=array(p.indices,1)
  const geo=new BufferGeometry().setAttribute('position',pos).setIndex(indices)
  return {geo,pos,indices,glb,p,array}
}
function inspect(n,item,variant,tint){
  const {geo,pos,indices,glb,p,array}=primitive(n)
  const material=glb.materials[p.material],pbr=material.pbrMetallicRoughness||{}
  assert.equal(glb.materials.length,1);assert.equal(p.material,0)
  assert.equal(material.doubleSided,true);assert.equal(material.alphaMode??'OPAQUE','OPAQUE')
  assert.ok(!glb.textures?.length&&!Object.keys(material.extensions||{}).length)
  const c=array(p.attributes.COLOR_0,3),normal=array(p.attributes.NORMAL,3)
  assert.equal(glb.accessors[p.attributes.COLOR_0].type,'VEC3')
  assert.equal(indices.count%3,0)
  assert.equal(c.count,pos.count);assert.equal(normal.count,pos.count)
  const colors=new Set(),roots=[]
  const rgb=new Vector3(),point=new Vector3(),nrm=new Vector3()
  const min=[1,1,1],max=[0,0,0],mean=[0,0,0]
  const base=pbr.baseColorFactor||[1,1,1,1]
  new Color(tint).toArray().forEach((v,i)=>eq(v,base[i]))
  for(let i=0;i<pos.count;i++){
    const channels=rgb.fromBufferAttribute(c,i).toArray()
    for(let j=0;j<3;j++){
      const k=channels[j]
      assert.ok(k>=0&&k<=1)
      min[j]=Math.min(min[j],k);max[j]=Math.max(max[j],k);mean[j]+=k/pos.count
    }
    colors.add(channels.map(v=>Math.round(v*255)).join())
    point.fromBufferAttribute(pos,i)
    assert.ok(point.toArray().every(Number.isFinite))
    const len=nrm.fromBufferAttribute(normal,i).length()
    assert.ok(len>.99&&len<1.01)
    if(point.y<1e-5)roots.push(point.toArray())
  }
  assert.ok(colors.size>3&&roots.length>0)
  geo.computeBoundingBox()
  const box=geo.boundingBox
  eq(box.min.y,0);eq(box.max.y,item.height)
  const a=new Vector3(),b=new Vector3(),d=new Vector3()
  let degenerate=0
  for(let i=0;i<indices.count;i+=3){
    a.fromBufferAttribute(pos,indices.getX(i))
    b.fromBufferAttribute(pos,indices.getX(i+1))
    d.fromBufferAttribute(pos,indices.getX(i+2))
    if(!(b.sub(a).cross(d.sub(a)).lengthSq()>1e-24))degenerate++
  }
  assert.equal(degenerate,0,'invalid or degenerate triangles in '+n.mesh)
  const info={hash:n.mesh,asset:item.id,variant,tint,vertices:pos.count,triangles:indices.count/3,degenerate,
    colorCount:colors.size,min,max,mean,base,roughness:pbr.roughnessFactor,doubleSided:material.doubleSided,roots}
  return info
}
const terrain=positions.get('@terrain'),g=primitive(terrain).geo
assert.deepEqual(terrain.translation,[0,0,0]);assert.deepEqual(terrain.scale,[1,1,1])
const bvh=new MeshBVH(g),ray=new Ray(new Vector3(),new Vector3(0,-1,0))
const ground=(x,z)=>{
  ray.origin.set(x,5000,z)
  const hit=bvh.raycastFirst(ray,DoubleSide)
  return hit?.point.y
}
for(const obj of site.objects){
  if(obj.body.kind!=='prop')continue
  const item=site.library.get(obj.body.asset)
  if(!item.wildflower)continue
  const n=positions.get(obj.id)
  assert.ok(n&&n.mesh&&n.kind==='prop'&&n.sourceId===obj.sourceId&&n.sample===obj.sample)
  assert.equal(n.collision,'none')
  assert.ok(!site.obstacles.some(o=>o.id===n.id))
  assert.equal(item.source,'procedural')
  const credit=credits.generated.find(c=>c.id===item.id)
  assert.ok(credit&&credit.origin==='original'&&credit.source==='MapStudio/renderer/wildflowers.ts')
  const variant=(obj.body.variant??hash(n.id)%3)%3
  const key=JSON.stringify([item.id,variant,obj.tint])
  if(keys.has(key))assert.equal(n.mesh,keys.get(key))
  keys.set(key,n.mesh)
  if(!models.has(n.mesh))models.set(n.mesh,inspect(n,item,variant,obj.tint))
  const model=models.get(n.mesh)
  const q=new Quaternion().setFromEuler(new Euler(...obj.rotation.map(v=>v*Math.PI/180),'YXZ'))
  eq(Math.abs(q.dot(new Quaternion(...n.rotation))),1)
  const h=(obj.body.height??item.height)/item.height
  for(let i=0;i<3;i++){eq(n.translation[i],obj.position[i]);eq(n.scale[i],obj.scale[i]*h)}
  const [x,y,z]=n.translation
  const transform=new Matrix4().compose(new Vector3(...n.translation),q,new Vector3(...n.scale))
  const rawHeight=ground(x,z),error=rawHeight===undefined?null:y-rawHeight
  const gaps=[]
  for(const v of model.roots){
    const p=new Vector3(...v).applyMatrix4(transform)
    const gy=ground(p.x,p.z)
    if(gy!==undefined)gaps.push(p.y-gy)
  }
  const delta=gaps.length?Math.max(...gaps.map(Math.abs)):null
  counts[item.id]=(counts[item.id]||0)+1
  rows.push({id:n.id,sourceId:n.sourceId,sample:n.sample,asset:item.id,variant,mesh:n.mesh,position:n.translation,
    rotation:n.rotation,scale:n.scale,terrainDelta:error,rootDelta:delta,baseAboveSDK:y-site.ground.height([x,z])})
}
assert.ok(rows.length>0)
assert.equal(keys.size,models.size,'distinct flower variants resolved to the same GLB')
const samples=rows.filter(r=>r.sample!==undefined)
assert.equal(samples.length,new Set(samples.map(r=>JSON.stringify([r.sourceId,r.sample]))).size,
  'duplicate scatter sample')
const output=join(folder,'exchange')
await mkdir(folder,{recursive:true})
await mkdir(output)
await mkdir(join(output,'Models'))
const save=async(file,digest)=>{
  if(digest)assert.equal(sha(files[file]),digest)
  await writeFile(join(output,file),files[file],{flag:'wx'})
}
await save('manifest.json');await save('world.json',manifest.worldSHA256);await save('credits.json',manifest.creditsSHA256)
if(manifest.navigationSHA256)await save('navigation.json',manifest.navigationSHA256)
for(const m of manifest.meshes)await save(meshPath(m.hash),m.hash)
const stage=join(folder,'Garden.directorpack')
await pack(output,stage)
const director=unzipSync(await readFile(stage)),project=json(director['project.director'])
const props=new Map(project.props.map(o=>[o.id,o]))
for(const m of models.values())assert.equal(sha(director[meshPath(m.hash)]),m.hash)
for(const row of rows){
  const p=props.get(row.id)
  assert.ok(p&&!p.walkSurface&&p.asset==='glb:'+row.mesh)
  for(let i=0;i<3;i++){
    const k='xyz'[i]
    eq(p.position[k],row.position[i]*(i?1:-1))
    eq(p.scale[k],row.scale[i])
  }
  const euler=new Euler(...['x','y','z'].map(k=>p.rotation[k]*Math.PI/180),'YXZ')
  const [x,y,z,w]=row.rotation
  eq(Math.abs(new Quaternion().setFromEuler(euler).dot(new Quaternion(x,-y,-z,w))),1)
}
checks.flora=rows.length;checks.flowerMeshes=models.size
checks.individual=rows.filter(r=>r.sample===undefined).length
checks.samples=rows.length-checks.individual
checks.sources=new Set(rows.map(r=>r.sourceId)).size
checks.degenerate=[...models.values()].reduce((n,m)=>n+m.degenerate,0)
for(const k of ['terrainDelta','rootDelta','baseAboveSDK']){
  const a=rows.filter(r=>r[k]!==null).map(r=>Math.abs(r[k])).sort((a,b)=>a-b)
  checks[k]={measured:a.length,missing:rows.length-a.length,max:a.at(-1),p95:a[Math.ceil(a.length*.95)-1],over3cm:a.filter(v=>v>.03).length}
}
const report={checks,models:[...models.values()],rows}
await writeFile(join(folder,'flora.json'),JSON.stringify(report,null,2),{flag:'wx'})
console.log(checks)
