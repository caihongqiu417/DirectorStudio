/** Independent vertical triangle hits in the two actual UI exchange packages.
 * Scoped to the flat single-mesh GLBs emitted by this exporter, uncompressed
 * VEC3 float positions and indexed triangles. Does not use a browser. */
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {unzipSync,strFromU8} from 'fflate'
import {BufferAttribute,BufferGeometry,Vector3,Quaternion,Matrix4,Ray,DoubleSide} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {readWorld,readExchange,meshPath,compile} from '../dist/sdk/index.js'
import assert from 'node:assert/strict'
const folder=process.argv[2]
const json=data=>JSON.parse(strFromU8(data))
const hash=b=>createHash('sha256').update(b).digest('hex')
const trace=JSON.parse(await readFile(join(folder,'trace.json')))
function triangles(bytes,n,filter){
  assert.equal(hash(bytes),n.mesh)
  const glb=Buffer.from(bytes),length=glb.readUInt32LE(12),doc=json(glb.subarray(20,20+length))
  const raw=glb.subarray(28+length)
  assert.equal(doc.nodes.length,1)
  const node=doc.nodes[0]
  const matrix=(pos=[0,0,0],q=[0,0,0,1],size=[1,1,1])=>new Matrix4().compose(new Vector3(...pos),new Quaternion(...q),new Vector3(...size))
  const xform=matrix(n.translation,n.rotation,n.scale).multiply(node.matrix?new Matrix4().fromArray(node.matrix):matrix(node.translation,node.rotation,node.scale))
  const attribute=(id,channels)=>{
    const a=doc.accessors[id],v=doc.bufferViews[a.bufferView]
    const ctor=({5123:Uint16Array,5125:Uint32Array,5126:Float32Array})[a.componentType]
    assert.ok(ctor&&(!v.byteStride||v.byteStride===channels*ctor.BYTES_PER_ELEMENT)&&v.buffer===0&&!a.sparse&&!a.normalized)
    assert.equal(a.type,channels===3?'VEC3':'SCALAR')
    const start=raw.byteOffset+(v.byteOffset||0)+(a.byteOffset||0)
    return new BufferAttribute(new ctor(raw.buffer,start,a.count*channels).slice(),channels)
  }
  const list=doc.meshes[node.mesh].primitives.filter(p=>filter(doc.materials[p.material]?.name||'')).map(p=>{
    assert.equal(p.mode??4,4)
    const g=new BufferGeometry().setAttribute('position',attribute(p.attributes.POSITION,3)).setIndex(attribute(p.indices,1))
    return new MeshBVH(g.applyMatrix4(xform))
  })
  assert.ok(list.length)
  const ray=new Ray(new Vector3(),new Vector3(0,-1,0))
  return ([x,z])=>{
    ray.origin.set(x,5000,z)
    const hits=list.map(b=>b.raycastFirst(ray,DoubleSide)?.point.y).filter(Number.isFinite)
    return hits.length?Math.max(...hits):null
  }
}
const details={}
const result={id:trace.id,stages:{}}
function structure(files,n){
  const buf=Buffer.from(files[meshPath(n.mesh)])
  const len=buf.readUInt32LE(12),doc=json(buf.subarray(20,20+len)),raw=buf.subarray(28+len)
  const digest=i=>{
    const v=doc.bufferViews[doc.accessors[i].bufferView]
    return hash(raw.subarray(v.byteOffset||0,(v.byteOffset||0)+v.byteLength))
  }
  const surfaces=doc.meshes.flatMap(m=>m.primitives.map(p=>digest(p.attributes.POSITION)+digest(p.indices))).sort()
  const {id,translation,rotation,scale}=n
  return {id,translation,rotation,scale,geometry:hash(surfaces.join())}
}
const max=(s,key,value,station,side=0)=>{
  if(!s[key]||s[key].value<value)s[key]={value,station,side}
}
for(const key of ['before','after']){
  const files=unzipSync(await readFile(join(folder,key+'-exchange.zip')))
  const manifest=readExchange(json(files['manifest.json']))
  assert.equal(hash(files['world.json']),manifest.worldSHA256)
  assert.equal(hash(files['navigation.json']),manifest.navigationSHA256)
  const world=readWorld(json(files['world.json'])),scene=compile(world)
  const r=scene.ground.decks.find(n=>n.node.id===trace.id)
  const path=manifest.nodes.find(n=>n.id===trace.id)
  const terrain=manifest.nodes.find(n=>n.kind==='terrain')
  assert.ok(path.mesh&&terrain.mesh&&r)
  const surface=name=>name.startsWith(r.route.surface+'/')
  const road=triangles(files[meshPath(path.mesh)],path,surface)
  const kerb=triangles(files[meshPath(path.mesh)],path,n=>!surface(n))
  const land=triangles(files[meshPath(terrain.mesh)],terrain,()=>true)
  const N=Math.ceil(r.curve.length/.125),step=r.curve.length/N,w=r.width/2
  const out=result.stages[key]={world:manifest.worldSHA256,path:path.mesh,terrain:terrain.mesh,length:r.curve.length,
    buildings:manifest.nodes.filter(n=>n.kind==='building').map(n=>structure(files,n)),
    stations:N+1,step,roadRays:0,kerbRays:0,misses:0,exposedTerrain:0,missingKerb:0,report:scene.ground.roadbeds?.reports.get(trace.id)}
  const rows=details[key]=[]
  let prev
  // Match the binary32 coordinates stored by glTF. Tiny tangent residuals
  // at the straight endcap otherwise put the outer ray beyond the last face.
  const query=(t,u)=>r.curve.at(t,u).point.map(Math.fround)
  for(let i=0;i<=N;i++){
    const t=i/N,s=i*step
    const sdk=[-w,0,w].map(u=>scene.ground.roadHeight(r,t,u))
    max(out,'gradeCrossPercent',Math.abs(sdk[0]-sdk[2])*100/r.width,s)
    const samples=[]
    for(const u of [-w+.16,-w/2,0,w/2,w-.16]){
      const p=query(t,u),y=scene.ground.roadHeight(r,t,u),a=road(p),g=land(p)
      out.roadRays++
      samples.push({u,sdk:y,asphalt:a,terrain:g})
      if(a===null||g===null){out.misses++;continue}
      max(out,'roadError',Math.abs(a-y),s,u)
      max(out,'soilAbove',g-a,s,u)
      if(g>a+.00001)out.exposedTerrain++
    }
    const center=samples[2].asphalt
    if(prev){
      max(out,'gradeLongPercent',Math.abs(sdk[1]-prev.sdk[1])*100/step,s-step/2)
      if(center!==null&&prev.center!==null)max(out,'meshLongPercent',Math.abs(center-prev.center)*100/step,s-step/2)
    }
    const outer=[samples[0].asphalt,samples.at(-1).asphalt]
    if(outer.every(Number.isFinite))max(out,'meshCrossPercent',Math.abs(outer[0]-outer[1])*100/(r.width-.32),s)
    const kerbs=[]
    if(i&&i<N)for(const u of [-w,w]){
      const p=query(t,u),a=kerb(p),y=scene.ground.floor(p)
      out.kerbRays++
      kerbs.push({u,sdk:y,kerb:a})
      if(a===null){out.missingKerb++;continue}
      max(out,'kerbError',Math.abs(a-y),s,u)
    }
    prev={sdk,center};rows.push({s,sdk,samples,kerbs})
  }
}
const [a,b]=[result.stages.before,result.stages.after]
assert.equal(a.length,b.length)
assert.deepEqual(a.buildings,b.buildings)
assert.notEqual(a.path,b.path);assert.notEqual(a.terrain,b.terrain)
const section=details.before.map((row,i)=>row.samples.map((q,j)=>details.after[i].samples[j].sdk-q.sdk))
result.insetCut=-Math.min(...section.flat());result.insetFill=Math.max(...section.flat())
result.ends=[0,a.stations-1].map(i=>Math.abs(details.before[i].sdk[1]-details.after[i].sdk[1]))
await writeFile(join(folder,'geometry.json'),JSON.stringify(result,null,2))
await writeFile(join(folder,'stations.json'),JSON.stringify(details))
for(const s of [a,b]){
  console.log(s.gradeLongPercent,s.gradeCrossPercent,s.meshLongPercent,s.meshCrossPercent,
    {error:s.roadError,soil:s.soilAbove,kerb:s.kerbError,exposed:s.exposedTerrain,misses:s.misses,missingKerb:s.missingKerb})
}
assert.ok(result.ends.every(v=>v<.00001))
assert.ok(b.gradeLongPercent.value<=18.001&&b.gradeCrossPercent.value<a.gradeCrossPercent.value)
assert.ok(!b.misses&&!b.missingKerb&&!b.exposedTerrain&&b.kerbError.value<.001)
