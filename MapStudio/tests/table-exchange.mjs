/** Check a committed UI exchange against its compiled source, then inspect
 * actual GLB triangles. No rendering, engine, texture decode or extraction. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,writeFile} from 'node:fs/promises'
import {strFromU8,unzipSync} from 'fflate'
import {BufferAttribute,BufferGeometry,DoubleSide,Euler,Line3,Matrix4,Quaternion,Ray,Triangle,Vector3} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import * as sdk from '../dist/sdk/index.js'
const {compile,meshPath,readExchange,readWorld}=sdk

const args=process.argv.slice(2)
const controls=args.at(-1)==='--controls'&&args.pop()
const [input,output,manualChild,manualParent]=args
assert.ok(input&&output&&!!manualChild===!!manualParent,
  'node tests/table-exchange.mjs <exchange.zip> <new-report.json> [manual-child-id manual-parent-id] [--controls]')
const sha=data=>createHash('sha256').update(data).digest('hex')
const zip=await readFile(input)
const files=unzipSync(zip),json=name=>JSON.parse(strFromU8(files[name]))
const doc=readExchange(json('manifest.json')),raw=json('world.json')
assert.equal(sha(files['world.json']),doc.worldSHA256)
assert.equal(doc.coordinates,'RH_Y_UP_METRES_XYZW')
for(const m of doc.meshes)assert.equal(sha(files[meshPath(m.hash)]),m.hash)
const world=readWorld(raw),site=compile(world)
assert.equal(doc.id,world.id)
const authored=new Map(world.nodes.map(n=>[n.id,n]))
const exported=new Map(doc.nodes.map(n=>[n.id,n]))
const sourcePairs=raw.nodes.filter(n=>n.rest!==undefined).map(n=>[n.id,n.rest])
for(const [id,parent] of sourcePairs)assert.equal(authored.get(id)?.rest,parent)
assert.equal(authored.size,world.nodes.length)
if(manualChild)assert.equal(sourcePairs.length,0,'manual IDs are accepted only for old worlds without rest')
const pairs=manualChild?[[manualChild,manualParent]]:sourcePairs
assert.ok(pairs.length,'no rest relationship in world.json')
const tolerance={metric:1e-6,angularRadians:1e-6,contactMetres:.002,transverseMetres:1e-6,
  bottomBandMetres:.004,grid:64,normalY:Math.cos(Math.PI/6)}
const V=a=>new Vector3(...a)
const rotation=a=>new Quaternion().setFromEuler(new Euler(...a.map(v=>v*Math.PI/180),'YXZ'))
const trs=p=>new Matrix4().compose(V(p.translation),new Quaternion(...p.rotation),V(p.scale))
const distance=(a,b)=>V(a).distanceTo(V(b))
const rotationError=(a,b)=>a.angleTo(b)
const poseCache=new Map(),meshCache=new Map(),placedGeometry=new WeakMap()

// Never derive local metres by inverse-transforming the rendered child. Build
// the expected pose from the authored record, then invert the exported pose.
function placement(id){
  if(poseCache.has(id))return poseCache.get(id)
  const n=authored.get(id),obj=site.byId.get(id),p=exported.get(id)
  assert.ok(n&&obj&&p&&p.mesh&&p.kind==='prop',id+' is not a visible exported prop')
  assert.equal(obj.sourceId,id);assert.equal(p.sourceId,id)
  assert.equal(obj.id,p.id);assert.equal(obj.body.asset,n.body.asset)
  assert.equal(p.collision,site.obstacles.some(o=>o.id===id)?'solid':'none')
  const info=site.library.get(n.body.asset)
  const factor=(n.body.height??info.height)/info.height
  const scale=n.scale.map(k=>k*factor)
  const q=new Quaternion(...p.rotation)
  const residual={compiledTranslation:distance(p.translation,obj.position),
    compiledAngle:rotationError(q,rotation(obj.rotation)),size:distance(p.scale,scale)}
  const parent=n.rest?poseCache.get(n.rest):undefined
  assert.ok(!n.rest||parent,'expected visible support '+n.rest)
  const basis=parent?trs(parent.p):null
  let local
  if(parent){
    const pp=parent.p,qp=new Quaternion(...pp.rotation)
    const support=site.byId.get(n.rest)
    const expected=V(n.position).applyMatrix4(basis)
    const expectedRotation=qp.clone().multiply(rotation(n.rotation))
    const recovered=V(p.translation).applyMatrix4(basis.clone().invert())
    const recoveredRotation=qp.clone().invert().multiply(q)
    local={nominalMetres:n.position,anglesDegrees:n.rotation,recoveredMetres:recovered.toArray(),
      recoveredAnglesDegrees:new Euler().setFromQuaternion(recoveredRotation,'YXZ').toArray().slice(0,3).map(k=>k*180/Math.PI)}
    residual.forwardPosition=distance(p.translation,expected.toArray())
    residual.reversePosition=distance(n.position,recovered.toArray())
    residual.forwardAngle=rotationError(q,expectedRotation)
    residual.reverseAngle=rotationError(rotation(n.rotation),recoveredRotation)
    residual.sdkScale=distance(pp.scale,sdk.supportScale(support,site.library))
    residual.sdkInverse=distance(n.position,sdk.toSupport(support,p.translation,site.library))
    const delta=V(p.translation).sub(V(pp.translation)).toArray()
    residual.sdkDelta=distance(n.position,sdk.toSupport(support,delta,site.library,true))
  }
  // Independently compose point transforms in adapter coordinates and map back.
  const [x,y,z]=p.translation,[a,b,c,d]=p.rotation,[sx,sy,sz]=p.scale
  const units={unity:{translation:[-x,y,z],rotation:[a,-b,-c,d],scale:p.scale},
    unreal:{translation:[100*x,100*z,100*y],rotation:[-a,-c,-b,d],scale:[sx,sz,sy]}}
  const unity=([x,y,z])=>[-x,y,z],ue=([x,y,z])=>[100*x,100*z,100*y],back=([x,y,z])=>[x/100,z/100,y/100]
  const probes=[[0,0,0],[1,0,0],[0,1,0],[0,0,1]]
  const errors=probes.map(pt=>{
    const apply=(v,pose)=>V(v).applyMatrix4(trs(pose)).toArray(),expected=apply(pt,p)
    return [distance(expected,unity(apply(unity(pt),units.unity))),distance(expected,back(apply(ue(pt),units.unreal)))]
  })
  residual.unitRoundTrip=Math.max(...errors.flat())
  for(const [key,value] of Object.entries(residual))
    assert.ok(value<=(key.includes('Angle')?tolerance.angularRadians:tolerance.metric),id+' '+key+' '+value)
  const result={p,proof:{id,name:n.name,asset:n.body.asset,mesh:p.mesh,rest:n.rest,local,
    nominalHeight:info.height,heightFactor:factor,nodeScale:n.scale,
    world:{translation:p.translation,rotation:p.rotation,scale:p.scale},units,residual}}
  poseCache.set(id,result)
  return result
}

// This editor publishes one static GLB node with one or more triangle primitives.
// Expand the primitive-specific indices before constructing the world-space BVH.
function parseMesh(hash){
  if(meshCache.has(hash))return meshCache.get(hash)
  const data=Buffer.from(files[meshPath(hash)]),size=data.readUInt32LE(12)
  assert.equal(data.toString('ascii',0,4),'glTF')
  assert.equal(data.readUInt32LE(4),2);assert.equal(data.readUInt32LE(8),data.length)
  const glb=JSON.parse(data.subarray(20,20+size)),bin=data.subarray(28+size)
  assert.deepEqual(glb.nodes,[{mesh:0}]);assert.equal(glb.meshes.length,1)
  const points=[],indices=[]
  function read(index,position){
    const a=glb.accessors[index],v=glb.bufferViews[a.bufferView]
    assert.equal(v.buffer,0);assert.ok(!a.normalized&&!a.sparse)
    const offset=(a.byteOffset??0)+(v.byteOffset??0)
    const width=position?12:({5121:1,5123:2,5125:4})[a.componentType]
    assert.ok(width);assert.equal(a.type,position?'VEC3':'SCALAR')
    if(position)assert.equal(a.componentType,5126)
    return Array.from({length:a.count},(_,i)=>{
      const k=offset+i*(v.byteStride??width)
      return position?[bin.readFloatLE(k),bin.readFloatLE(k+4),bin.readFloatLE(k+8)]:bin.readUIntLE(k,width)
    })
  }
  for(const part of glb.meshes[0].primitives){
    assert.equal(part.mode??4,4)
    const pos=read(part.attributes.POSITION,true),base=points.length
    for(const point of pos){assert.ok(point.every(Number.isFinite));points.push(point)}
    const ind=part.indices===undefined?pos.keys():read(part.indices,false)
    for(const i of ind){assert.ok(i<pos.length);indices.push(base+i)}
  }
  assert.equal(indices.length/3,doc.meshes.find(m=>m.hash===hash).triangles)
  const result={points,indices}
  meshCache.set(hash,result)
  return result
}
function geometry(p){
  if(placedGeometry.has(p))return placedGeometry.get(p)
  const {points,indices}=parseMesh(p.mesh)
  const g=new BufferGeometry().setAttribute('position',new BufferAttribute(new Float64Array(points.flat()),3))
  g.setIndex(indices)
  g.applyMatrix4(trs(p));g.computeBoundingBox()
  g.boundsTree=new MeshBVH(g)
  placedGeometry.set(p,g)
  return g
}

// The line where two faces meet is not a penetration depth. Report all contacts,
// and separately count transverse crossings where both planes split the other face.
function surfaces(child,parent){
  const m=new Matrix4(),line=new Line3()
  let intersections=0,transverse=0
  const examples=[]
  function span(plane,t){
    const a=plane.distanceToPoint(t.a),b=plane.distanceToPoint(t.b),c=plane.distanceToPoint(t.c)
    return Math.min(Math.max(a,b,c),-Math.min(a,b,c))
  }
  child.boundsTree.bvhcast(parent.boundsTree,m,{intersectsTriangles(a,b){
    if(!a.intersectsTriangle(b,line,true))return false
    intersections++
    if(Math.min(span(a.plane,b),span(b.plane,a),line.distance())>tolerance.transverseMetres){
      transverse++
      if(examples.length<4)examples.push([line.start.toArray(),line.end.toArray()])
    }
    return false
  }})
  const minDistance=intersections?0:child.boundsTree.closestPointToGeometry(parent,m,{},undefined,1e-10).distance
  assert.ok(Number.isFinite(minDistance))
  return {minDistance,intersections,transverse,examples}
}
const orient=([x,z],[u,v],[s,t])=>(u-x)*(t-z)-(v-z)*(s-x)
function hull(points){
  function half(a){
    const h=[]
    for(const p of a){
      while(h.length>1&&orient(h.at(-2),h.at(-1),p)<=1e-14)h.pop()
      h.push(p)
    }
    return h.slice(0,-1)
  }
  const sort=points.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1])
  return half(sort).concat(half(sort.reverse()))
}
function polygon(points,centre,pivot){
  const h=hull(points)
  if(h.length<3)return {area:0,hull:h,centroidMargin:null,pivotMargin:null}
  const margin=p=>{
    let inside=true,nearest=Infinity
    for(let i=0;i<h.length;i++){
      const a=h[i],b=h[(i+1)%h.length]
      const dx=b[0]-a[0],dz=b[1]-a[1],px=p[0]-a[0],pz=p[1]-a[1]
      if(orient(a,b,p)<0)inside=false
      const t=Math.max(0,Math.min(1,(px*dx+pz*dz)/(dx*dx+dz*dz)))
      nearest=Math.min(nearest,Math.hypot(px-dx*t,pz-dz*t))
    }
    return inside?nearest:-nearest
  }
  const area=h.reduce((s,p,i)=>s+orient(h[0],p,h[(i+1)%h.length])/2,0)
  return {area,hull:h,centroidMargin:margin(centre),pivotMargin:margin(pivot)}
}
// A projected area-weighted surface centroid is a proxy for unknown mass. Ray
// samples use real lower faces plus their vertices so small feet are not lost.
function bearing(child,parent,p){
  const t=new Triangle(),centre=new Vector3(),mid=new Vector3()
  const pos=child.attributes.position
  let area=0
  const bases=new Map()
  const {min,max}=child.boundingBox
  const band=min.y+tolerance.bottomBandMetres
  const push=point=>{
    if(point.y>band)return
    const key=point.x.toFixed(7)+'/'+point.z.toFixed(7)
    if(!bases.has(key)||bases.get(key).y>point.y)bases.set(key,point.clone())
  }
  for(let i=0;i<child.index.count;i+=3){
    t.setFromAttributeAndIndices(pos,...child.index.array.subarray(i,i+3))
    const a=t.getArea()
    if(!a)continue
    area+=a;centre.addScaledVector(t.getMidpoint(mid),a)
    push(t.a);push(t.b);push(t.c)
  }
  assert.ok(area>0)
  centre.divideScalar(area)
  const up=new Ray(new Vector3(),new Vector3(0,1,0)),down=new Ray(new Vector3(),new Vector3(0,-1,0))
  const below=min.y-.1,above=parent.boundingBox.max.y+.1
  const n=tolerance.grid
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    up.origin.set(min.x+(max.x-min.x)*(i+.5)/n,below,min.z+(max.z-min.z)*(j+.5)/n)
    const hit=child.boundsTree.raycastFirst(up,DoubleSide,0,band-below)
    if(hit)push(hit.point)
  }
  const contacts=[],gaps=[]
  const tighter=[.0001,.0005,.001].map(limit=>({limit,points:[]}))
  let deepest=null,misses=0
  for(const {x,y,z} of bases.values()){
    down.origin.set(x,above,z)
    const hits=parent.boundsTree.raycast(down,DoubleSide).filter(h=>h.face.normal.y>=tolerance.normalY)
    hits.sort((a,b)=>Math.abs(a.point.y-y)-Math.abs(b.point.y-y))
    if(!hits.length){misses++;continue}
    const gap=y-hits[0].point.y
    gaps.push(gap)
    if(!deepest||gap<deepest.gap)deepest={gap,child:[x,y,z],parent:hits[0].point.toArray()}
    if(Math.abs(gap)<=tolerance.contactMetres)contacts.push([x,z])
    for(const t of tighter)if(Math.abs(gap)<=t.limit)t.points.push([x,z])
  }
  gaps.sort((a,b)=>a-b)
  const support=polygon(contacts,[centre.x,centre.z],[p.translation[0],p.translation[2]])
  const sensitivity=tighter.map(({limit,points})=>{
    const {area,centroidMargin,pivotMargin}=polygon(points,[centre.x,centre.z],[p.translation[0],p.translation[2]])
    return {limit,samples:points.length,area,centroidMargin,pivotMargin}
  })
  return {surfaceCentroid:centre.toArray(),baseProbes:bases.size,misses,near:contacts.length,
    verticalGap:{min:gaps[0]??null,median:gaps[Math.floor(gaps.length/2)]??null,max:gaps.at(-1)??null,deepest},
    support,sensitivity,stable:support.area>0&&support.centroidMargin>0}
}
function check(child,parent){
  const a=geometry(child),b=geometry(parent)
  const mesh=surfaces(a,b),load=bearing(a,b,child)
  const issues=[]
  if(mesh.minDistance>tolerance.contactMetres)issues.push('separated')
  if(mesh.transverse)issues.push('transverse crossing')
  if(load.verticalGap.min!==null&&load.verticalGap.min < -tolerance.contactMetres)issues.push('base below supporting face')
  if(!load.stable)issues.push('surface centre outside contact polygon')
  return {triangles:{child:a.index.count/3,parent:b.index.count/3},mesh,load,issues}
}
function chain(id){
  const seen=new Set(),path=[]
  while(id){
    assert.ok(authored.has(id)&&!seen.has(id),'missing or cyclic support '+id)
    seen.add(id)
    const n=authored.get(id)
    path.push(n);id=n.rest
  }
  return path.reverse()
}
const rows=[]
for(const [id,parentId] of pairs){
  const child=authored.get(id),parent=authored.get(parentId)
  assert.ok(child&&parent&&child.id!==parent.id)
  const path=chain(parentId)
  if(!child.visible||path.some(n=>!n.visible)){
    assert.ok(!exported.has(id)&&!site.byId.has(id))
    rows.push({id,parentId,hidden:true})
    continue
  }
  for(const n of path)placement(n.id)
  const a=placement(id),b=placement(parentId)
  rows.push({id,parentId,child:a.proof,parent:b.proof,...check(a.p,b.p)})
}
const tested=rows.filter(r=>!r.hidden)
assert.ok(tested.length,'no visible supported pair')
// Siblings can each be supported by the table yet be intersecting one another.
// Sorted AABBs give a lower distance bound. Check exact mesh separation for
// candidates that might approach the current minimum, including every overlap.
const groups=new Map(),siblings=[]
for(const row of tested){
  if(!groups.has(row.parentId))groups.set(row.parentId,[])
  groups.get(row.parentId).push({id:row.id,g:geometry(exported.get(row.id))})
}
for(const [parentId,group] of groups){
  if(group.length<2)continue
  group.sort((a,b)=>a.g.boundingBox.min.x-b.g.boundingBox.min.x)
  let nearest=null,queries=0
  const touching=[]
  for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++){
    const a=group[i],b=group[j]
    if(nearest&&b.g.boundingBox.min.x-a.g.boundingBox.max.x>nearest.minDistance)break
    const pair={ids:[a.id,b.id],...surfaces(a.g,b.g)}
    queries++
    if(pair.intersections)touching.push(pair)
    if(!nearest||nearest.minDistance>pair.minDistance)nearest=pair
  }
  siblings.push({parentId,count:group.length,queries,nearest,touching})
}
const out={input,sha256:sha(zip),worldId:doc.id,units:'metres, radians unless noted',tolerance,
  mode:manualChild?'manual baseline without rest':'rest',sourcePairs:sourcePairs.length,
  measured:tested.length,failed:tested.filter(r=>r.issues.length).length,rows,siblings,
  siblingCrossings:siblings.reduce((sum,g)=>sum+g.touching.filter(pair=>pair.transverse).length,0)}
if(controls){
  // Diagnostics on a COPY of the first pair only. Do not use these transforms
  // when checking the actual authored/exported placements or their residuals.
  const first=tested[0],a=exported.get(first.id),b=exported.get(first.parentId)
  const parent=geometry(b),box=geometry(a).boundingBox
  const dx=parent.boundingBox.max.x-box.min.x+.05
  // Try to overhang an edge at this support level while retaining partial
  // contact. Also include a completely detached control beyond the bounds.
  const [cx,,cz]=first.load.surfaceCentroid
  const probe=new Ray(new Vector3(),new Vector3(0,-1,0))
  let edge=0
  for(let x=cx;x<parent.boundingBox.max.x;x+=Math.max(.001,dx/4096)){
    probe.origin.set(x,box.min.y+tolerance.contactMetres,cz)
    const hit=parent.boundsTree.raycastFirst(probe,DoubleSide,0,2*tolerance.contactMetres)
    if(hit&&hit.face.normal.y>=tolerance.normalY)edge=x-cx
  }
  const overhang=edge+.15*(box.max.x-box.min.x)
  out.syntheticControls=[]
  for(const [name,offset] of [['lift',[0,.01,0]],['sink',[0,-.01,0]],['edge',[overhang,0,0]],['outside',[dx,0,0]]]){
    const moved={...a,translation:V(a.translation).add(V(offset)).toArray()}
    const {mesh,load,issues}=check(moved,b)
    out.syntheticControls.push({name,offset,mesh,issues,near:load.near,margin:load.support.centroidMargin,
      minVertical:load.verticalGap.min})
  }
  // A positive control in a separate SDK world. The parent is rotated and
  // resized after placing a child. Source order intentionally lists child first.
  const small={...sdk.blank('support control',421),assets:world.assets}
  const base={...authored.get(b.id),anchor:undefined,rest:undefined,snap:'absolute',position:[0,0,0],
    scale:[1,1,1],rotation:[0,0,0]}
  const loose={...authored.get(a.id),anchor:undefined,rest:undefined,scale:[.85,1.1,.90],rotation:[0,-13,0]}
  const empty=compile(readWorld({...small,nodes:[base]}))
  const [arranged]=sdk.arrangeOn(empty,base.id,[loose],'left')
  const h=first.parent.nominalHeight
  const moved={...base,body:{...base.body,height:1.2*h},position:[-3.25,.72,1.6],
    rotation:[0,117,0],scale:[1.12,1.08,.96]}
  const rebuilt=compile(readWorld({...small,nodes:[arranged,moved]}))
  const placed=rebuilt.byId.get(a.id)
  const support={...b,translation:moved.position,rotation:rotation(moved.rotation).toArray(),scale:moved.scale.map(v=>v*1.2)}
  const position=V(arranged.position).applyMatrix4(trs(support))
  assert.ok(position.distanceTo(V(placed.position))<tolerance.metric)
  assert.deepEqual(placed.scale,loose.scale)
  assert.equal(placed.rotation[1],104)
  const inverse=sdk.toSupport(moved,placed.position,rebuilt.library)
  assert.ok(distance(inverse,arranged.position)<tolerance.metric)
  const child={...a,translation:placed.position,rotation:rotation(placed.rotation).toArray(),
    scale:placed.scale.map(v=>v*first.child.heightFactor)}
  out.syntheticFollow={support,child,local:arranged.position,inverse,measurement:check(child,support)}
  console.table(out.syntheticControls.map(({name,mesh,near,minVertical,margin})=>({
    name,distance:mesh.minDistance,crossings:mesh.transverse,near,minVertical,margin})))
}
await writeFile(output,JSON.stringify(out,null,2),{flag:'wx'})
console.table(tested.map(r=>({child:r.child.name,parent:r.parent.name,minimum:r.mesh.minDistance,
  pairs:r.mesh.intersections,crossings:r.mesh.transverse,vertical:r.load.verticalGap.min,
  samples:r.load.baseProbes,near:r.load.near,margin:r.load.support.centroidMargin,issues:r.issues.join(', ')})))
if(out.failed||out.siblingCrossings)process.exitCode=1
