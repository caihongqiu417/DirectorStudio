/** Geometry audit for the shop fixture. Does not start WebGL or a browser.
 * Bound to the four-footed table and stools, not a generic object detector. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {building} from '../renderer/architecture.js'
import {Palette,TextureBank} from '../renderer/kit.js'
import {TerrainCache} from '../renderer/landscape.js'
import {entrySlabs,horizontal,localXZ,type Compiled,type PlacedNode,type XYZ} from '../sdk/index.js'

type Vec=T.Vector3
type Face=[Vec,Vec,Vec]
type Support={face:Face,layer:'terrain'|'building'}
type Sample={quad:string,local:XYZ,world:XYZ,groundMesh:number,groundSDK:number,gapMesh:number,gapSDK:number}

function sampleFaces(g:T.BufferGeometry,visit:(face:Face)=>void){
  const pos=g.getAttribute('position'),idx=g.index
  const at=(i:number)=>new T.Vector3().fromBufferAttribute(pos,idx?idx.getX(i):i)
  for(let i=0;i<(idx?.count??pos.count);i+=3)visit([at(i),at(i+1),at(i+2)])
}

// Use the actual ground and stair/room floor meshes. A raised slab and the
// underlying terrain can cover the same XZ. Never subtract a constant height
// from a measured gap, or infer the floor from the object's pivot height.
function supports(site:Compiled,home:PlacedNode,items:PlacedNode[]){
  const surfaces:Support[]=[]
  const cache=new TerrainCache(),holder=new T.MeshStandardMaterial(),tt=site.world.terrain
  const terrain=cache.acquire(site,true,[tt.ground,tt.steep,tt.high],holder)
  sampleFaces(terrain,face=>{
    const minX=Math.min(...face.map(v=>v.x)),maxX=Math.max(...face.map(v=>v.x))
    const minZ=Math.min(...face.map(v=>v.z)),maxZ=Math.max(...face.map(v=>v.z))
    if(items.some(n=>n.position[0]>=minX-4&&n.position[0]<=maxX+4&&n.position[2]>=minZ-4&&n.position[2]<=maxZ+4))
      surfaces.push({face,layer:'terrain'})
  })
  holder.dispose();cache.dispose()
  assert(home.body.kind==='building')
  const pal=new Palette(site.world,new TextureBank())
  const house=building(home.body,pal,home.name,home.id)
  house.position.fromArray(home.position)
  house.rotation.set(...angles(home.rotation),'YXZ')
  house.scale.fromArray(home.scale)
  house.updateMatrixWorld(true)
  const slabs=entrySlabs(home.body),counts=slabs.map(()=>0)
  house.traverse(mesh=>{
    if(!(mesh instanceof T.Mesh))return
    sampleFaces(mesh.geometry,face=>{
      // Find top faces by local slab dimensions, before world transform.
      const index=slabs.findIndex(s=>face.every(v=>Math.abs(v.y-s.top)<1e-5&&
        Math.abs(Math.abs(v.x)-s.width/2)<1e-5&&Math.abs(Math.abs(v.z-s.z)-s.depth/2)<1e-5))
      if(index<0)return
      counts[index]++
      for(const v of face)v.applyMatrix4(mesh.matrixWorld)
      surfaces.push({face,layer:'building'})
    })
    mesh.geometry.dispose()
  })
  pal.dispose()
  assert.ok(counts.every(n=>n===2),'应测到每个地板或台阶顶面的两片三角形')
  return surfaces
}
const angles=(rot:XYZ):XYZ=>[rot[0]*Math.PI/180,rot[1]*Math.PI/180,rot[2]*Math.PI/180]

function height([a,b,c]:Face,x:number,z:number,clip=true){
  const dx=x-a.x,dz=z-a.z,bx=b.x-a.x,bz=b.z-a.z,cx=c.x-a.x,cz=c.z-a.z
  const det=bx*cz-cx*bz,u=(dx*cz-cx*dz)/det,v=(bx*dz-dx*bz)/det
  if(clip&&(u< -1e-8||v< -1e-8||u+v>1+1e-8))return -Infinity
  return a.y+u*(b.y-a.y)+v*(c.y-a.y)
}

function minimumGap(surfaces:Support[],foot:Sample[]){
  let gap=Infinity,where:XYZ|undefined,layer:Support['layer']|undefined
  for(const s of surfaces){
    const [a,b,c]=s.face
    if(foot.every(v=>v.world[0]<Math.min(a.x,b.x,c.x))||foot.every(v=>v.world[0]>Math.max(a.x,b.x,c.x))||
       foot.every(v=>v.world[2]<Math.min(a.z,b.z,c.z))||foot.every(v=>v.world[2]>Math.max(a.z,b.z,c.z)))continue
    let poly=foot.map(q=>new T.Vector3(...q.world))
    // The signed vertical gap is affine on the projected intersection.
    // Check every clipped vertex, not just the original foot vertices.
    for(const [l,r,o] of [[a,b,c],[b,c,a],[c,a,b]]){
      const orient=(p:Vec)=>(r.x-l.x)*(p.z-l.z)-(r.z-l.z)*(p.x-l.x)
      const sign=Math.sign(orient(o)),out:Vec[]=[]
      for(let i=0;i<poly.length;i++){
        const p=poly[i],q=poly[(i+1)%poly.length]
        const u=orient(p)*sign,v=orient(q)*sign
        if(u>=0)out.push(p)
        if((u<0)!==(v<0))out.push(p.clone().lerp(q,u/(u-v)))
      }
      poly=out
    }
    for(const p of poly){
      const g=p.y-height(s.face,p.x,p.z,false)
      if(g<gap){gap=g;where=p.toArray();layer=s.layer}
    }
  }
  return {gap,where,layer}
}

export async function shopContacts(site:Compiled,home:PlacedNode,items:PlacedNode[]){
  const surfaces=supports(site,home,items)
  function at(x:number,z:number){
    const y=Math.max(...surfaces.map(s=>height(s.face,x,z)))
    assert.ok(Number.isFinite(y),'没有地板或地形覆盖 '+[x,z])
    return y
  }
  async function mesh(n:PlacedNode){
    assert(n.body.kind==='prop'&&home.body.kind==='building')
    const item=site.library.get(n.body.asset)!
    const source=readFileSync(new URL('../data/models/'+item.id+'.glb',import.meta.url))
    const bytes=source.readUint32LE(12)
    const doc=JSON.parse(source.subarray(20,20+bytes).toString('utf8'))
    // Strip only the material binding for CPU decoding without a DOM.
    for(const m of doc.meshes)for(const part of m.primitives)delete part.material
    const json=Buffer.from(JSON.stringify(doc))
    assert.ok(bytes>=json.length)
    const stripped=Buffer.from(source)
    stripped.fill(32,20,20+bytes);json.copy(stripped,20)
    const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(stripped).buffer,'')
    scene.updateMatrixWorld(true)
    const box=new T.Box3().setFromObject(scene,true),origin=box.getCenter(new T.Vector3()).setY(item.supportY??box.min.y)
    const scale=(n.body.height??item.height)/(box.max.y-origin.y),rot=new T.Euler(...angles(n.rotation),'YXZ')
    const shift=new T.Vector3(...n.position),stretch=new T.Vector3(...n.scale)
    const points:Sample[]=[],faces:Sample[][]=[]
    scene.traverse(m=>{
      if(!(m instanceof T.Mesh))return
      const local:Sample[]=[],g=m.geometry
      for(let i=0;i<g.attributes.position.count;i++){
        const p=new T.Vector3().fromBufferAttribute(g.attributes.position,i).applyMatrix4(m.matrixWorld).sub(origin).multiplyScalar(scale).multiply(stretch)
        const [x,y,z]=p.toArray(),quad=(x>0?'E':'W')+(z>0?'S':'N')
        p.applyEuler(rot).add(shift)
        const h=at(p.x,p.z),f=site.ground.floor([p.x,p.z])
        const rec:Sample={quad,local:[x,y,z],world:p.toArray(),groundMesh:h,groundSDK:f,gapMesh:p.y-h,gapSDK:p.y-f}
        points.push(rec);local.push(rec)
      }
      const ix=(i:number)=>local[g.index?g.index.getX(i):i]
      for(let i=0;i<(g.index?.count??local.length);i+=3)faces.push([ix(i),ix(i+1),ix(i+2)])
      g.dispose()
    })
    const centre=horizontal(n.position),[x,z]=localXZ(home,centre)
    const area=Math.abs(x)<=home.body.width/2&&Math.abs(z)<=home.body.depth/2?'inside':'outside'
    const root=points.filter(v=>v.local[1]<.02)
    const perFoot=[]
    for(const key of ['WN','EN','WS','ES']){
      const f=root.filter(t=>t.quad===key)
      assert.ok(f.length,'模型缺少第 '+key+' 个脚点')
      const lowest=f.sort((a,b)=>a.gapMesh-b.gapMesh)[0]
      const faceMin=faces.filter(t=>t.some(v=>v.local[1]<.02&&v.quad===key))
        .map(t=>minimumGap(surfaces,t)).sort((a,b)=>a.gap-b.gap)[0]
      assert.ok(Number.isFinite(faceMin?.gap))
      assert.equal(faceMin.layer,area==='inside'?'building':'terrain')
      perFoot.push({faceMin,key,count:f.length,x:[Math.min(...f.map(p=>p.local[0])),Math.max(...f.map(p=>p.local[0]))],
        z:[Math.min(...f.map(p=>p.local[2])),Math.max(...f.map(p=>p.local[2]))],lowest})
    }
    const terrainM=site.ground.height(centre),floorM=site.ground.floor(centre),meshM=at(...centre)
    return {id:n.id,name:n.name,model:item.id,area,assetSHA:createHash('sha256').update(source).digest('hex'),
      vertices:points.length,faceCount:faces.length,rootSamples:root.length,terrainM,floorM,meshM,
      centerSDK:n.position[1]-floorM,centerMesh:n.position[1]-meshM,perFoot}
  }
  const footprints=[]
  for(const n of items)footprints.push(await mesh(n))
  return footprints
}
