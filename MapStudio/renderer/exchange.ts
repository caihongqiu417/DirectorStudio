import * as T from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { strToU8, zip } from 'fflate'
import { compile, type PlacedNode } from '../sdk/compiler.js'
import { readExchange, meshPath, type Exchange, type Placement } from '../sdk/exchange.js'
import { readWorld } from '../sdk/session.js'
import { navigationSchema, type NavigationData } from '../sdk/network.js'
import { buildNavigation } from '../sdk/navigation.js'
import type { World } from '../sdk/model.js'
import { deg } from '../sdk/geometry.js'
import { Cache, buildView, type SceneView } from './set.js'
import { bakeTerrain } from './landscape.js'
import { type Media, type Part } from './library.js'

type Bytes=Uint8Array<ArrayBuffer>
const json=(value:unknown)=>strToU8(JSON.stringify(value,null,2)) as Bytes
async function digest(data:Bytes){
  const hash=await crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
}

/** A publication is recompiled from one committed world. Never export the
 * current viewport graph: it may show a draft, a clay pass or a selection. */
type Progress=(message:string)=>void
export async function exportExchange(world:World,media:Media,navigation?:NavigationData,progress?:Progress):Promise<Blob>{
  const markers=navigation&&navigationSchema.parse(navigation)
  if(markers&&markers.worldId!==world.id)throw Error('玩法标记不属于当前地图。')
  const cache=new Cache()
  let view:SceneView|undefined
  try{
    view=await buildView(compile(readWorld(world)),cache,media)
    const files=await collect(view,markers,progress)
    progress?.('正在打包场景')
    return await new Promise<Blob>((resolve,reject)=>zip(files,{level:1},(err,data)=>{
      if(err)reject(err)
      else resolve(new Blob([data as Bytes],{type:'application/zip'}))
    }))
  }finally{view?.dispose();cache.dispose()}
}

// Terrain albedo receives exactly the same paint weights as the live viewport.
// The extra horizon ring is decorative and must not enlarge the playable tile.
function bake(view:SceneView):Part {
  const renderer=new T.WebGLRenderer()
  const span=view.site.world.terrain.span
  let canvas:HTMLCanvasElement
  try{canvas=bakeTerrain(renderer,view.land,span)}
  finally{renderer.dispose();renderer.forceContextLoss()}
  const map=new T.CanvasTexture(canvas)
  map.flipY=false
  map.colorSpace=T.SRGBColorSpace
  map.userData.mimeType='image/jpeg'
  const material=new T.MeshStandardMaterial({name:'terrain',map,roughness:view.land.mesh.material.roughness})
  const source=view.land.mesh.geometry
  const p=source.attributes.position, normal=source.attributes.normal
  const remap=new Int32Array(p.count).fill(-1)
  const vertices:number[]=[],normals:number[]=[],uv:number[]=[],indices:number[]=[]
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),z=p.getZ(i)
    if(Math.max(Math.abs(x),Math.abs(z))>Math.fround(span/2))continue
    remap[i]=vertices.length/3
    vertices.push(x,p.getY(i),z)
    normals.push(normal.getX(i),normal.getY(i),normal.getZ(i))
    uv.push(.5+x/span,.5+z/span)
  }
  const idx=source.index!.array
  for(let i=0;i<idx.length;i+=3){
    const a=remap[idx[i]],b=remap[idx[i+1]],c=remap[idx[i+2]]
    if(a>=0&&b>=0&&c>=0)indices.push(a,b,c)
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geometry.setIndex(indices)
  return {geometry,material}
}

function authored(node:PlacedNode):T.Matrix4 {
  const [x,y,z]=node.rotation
  return new T.Matrix4().compose(new T.Vector3(...node.position),
    new T.Quaternion().setFromEuler(new T.Euler(x*deg,y*deg,z*deg,'YXZ')),new T.Vector3(...node.scale))
}
function transform(matrix:T.Matrix4) {
  const p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3()
  matrix.decompose(p,q,s)
  return {translation:p.toArray(),rotation:q.toArray(),scale:s.toArray()}
}
function localParts(root:T.Object3D,placement:T.Matrix4){
  const inverse=placement.clone().invert(), parts:Part[]=[]
  root.traverse(mesh=>{
    if(!(mesh instanceof T.Mesh)||!mesh.geometry.attributes.position?.count)return
    const geometry=mesh.geometry.clone().applyMatrix4(inverse.clone().multiply(mesh.matrixWorld))
    geometry.deleteAttribute('sway')
    let material=mesh.material
    if(mesh.userData.water){
      material=new T.MeshStandardMaterial({name:'water',color:material.uniforms.color.value,roughness:.16,side:T.DoubleSide})
    }
    if(!(material instanceof T.MeshStandardMaterial))throw Error('无法转换材质 '+mesh.name)
    parts.push({geometry,material})
  })
  return parts
}

/** Capture tangent space for normal-mapped materials instead of allowing each
 * importer to infer a different basis. A collapsed UV island has no U axis.
 * In that case use a stable perpendicular and keep the authored handedness. */
function withTangents(source:T.BufferGeometry,material:T.MeshStandardMaterial){
  if(!material.normalMap||source.attributes.tangent||!source.attributes.uv)return source
  const g=source.clone()
  if(!g.index)g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i))
  g.computeTangents()
  const tangent=g.attributes.tangent
  const t=new T.Vector3(),n=new T.Vector3()
  for(let i=0;i<tangent.count;i++){
    t.fromBufferAttribute(tangent,i)
    n.fromBufferAttribute(g.attributes.normal,i)
    if(!n.lengthSq())n.set(0,1,0)
    if(!t.lengthSq()||Math.abs(t.dot(n))>1e-5){
      const alternative=Math.abs(n.x)<.8
      t.set(alternative?1:0,alternative?0:1,0).cross(n).normalize()
      tangent.setXYZ(i,t.x,t.y,t.z)
    }
  }
  return g
}

/** GLB primitives share one static mesh, so Interchange can create a single
 * selectable actor without merging different authored objects. */
async function encode(parts:Part[],tint:string) {
  const exporter=new GLTFExporter()
  exporter.register(writer=>({afterParse(){
    // Three's plugin API exposes the in-progress document at runtime.
    const {json}=writer as unknown as {json:{meshes:{primitives:unknown[]}[],nodes:unknown[],scenes:unknown[]}}
    json.meshes=[{primitives:json.meshes.flatMap(m=>m.primitives)}]
    json.nodes=[{mesh:0}];json.scenes=[{nodes:[0]}]
  }}))
  const scene=new T.Scene(), box=new T.Box3()
  let triangles=0
  for(const {geometry,material} of parts){
    geometry.computeBoundingBox()
    box.union(geometry.boundingBox!)
    triangles+=(geometry.index?.count??geometry.attributes.position.count)/3
    const m=material.clone()
    // The catalogue packer encodes AO/Roughness/1. Preserve its packed
    // channels rather than generating another image for every material.
    if(m.userData.materialId&&m.roughnessMap===m.aoMap&&!m.metalnessMap)
      m.metalnessMap=m.roughnessMap
    if(m.emissiveIntensity===0){m.emissive.set(0);m.emissiveIntensity=1}
    m.color.multiply(new T.Color(tint))
    for(const texture of Object.values(m)){
      if(!(texture instanceof T.Texture))continue
      const image=texture.image
      if(image instanceof HTMLImageElement){
        await image.decode()
        if(/\.jpe?g$/i.test(image.src))texture.userData.mimeType='image/jpeg'
      }
    }
    scene.add(new T.Mesh(withTangents(geometry,m),m))
  }
  if(!triangles)throw Error('未找到可导出的三角形。')
  const data=new Uint8Array(await exporter.parseAsync(scene,{binary:true}) as ArrayBuffer)
  return {data,info:{hash:await digest(data),bytes:data.length,triangles,materials:parts.length,
    min:box.min.toArray(),max:box.max.toArray()}}
}

async function collect(view:SceneView,markers?:NavigationData,progress?:Progress){
  const {site,lighting}=view,{world}=site
  const files:Record<string,Bytes>={'world.json':json(world)}
  let anchors:Exchange['markers']
  if(markers){
    files['navigation.json']=json(markers)
    // Resolve all supported attachment types with SDK navigation itself.
    // No gameplay rules are imposed or serialized into the published map.
    const graph=buildNavigation(site,{...markers,links:[]},{mode:'links'})
    anchors=markers.markers.map(({id,tags})=>({id,tags,translation:graph.vertices[graph.markers.get(id)!]}))
  }
  const results:Exchange['meshes']=[],nodes:Placement[]=[]
  const notes=[...site.notes,'地形仅导出可编辑范围，颜色烘为 2048 像素贴图。天空、反射、风和后处理由宿主重建。']
  const meshes=new Map<string,string>()
  const save=async(key:string,parts:()=>Part[],tint='#ffffff')=>{
    if(meshes.has(key))return meshes.get(key)!
    const {data,info}=await encode(parts(),tint)
    const path=meshPath(info.hash)
    if(!files[path]){files[path]=data;results.push(info)}
    meshes.set(key,info.hash)
    return info.hash
  }
  const layer=async(kind:'terrain'|'water'|'cover',name:string,parts:()=>Part[])=>{
    progress?.('正在导出'+name)
    const id='@'+kind
    nodes.push({id,sourceId:id,name,kind,group:'',note:'',locked:false,collision:kind==='terrain'?'floor':'none',
      ...transform(new T.Matrix4()),mesh:await save(id,parts)})
  }
  await layer('terrain','地形',()=>[bake(view)])
  const cover:T.Mesh[]=[]
  for(const child of view.root.children){
    if(child.userData.water&&!child.userData.id)await layer('water','水面',()=>localParts(child,new T.Matrix4()))
    if(child.userData.detail&&child instanceof T.Mesh&&child.geometry.attributes.position.count)
      cover.push(child)
  }
  if(cover.length)await layer('cover','地表覆盖',()=>cover.flatMap(m=>localParts(m,new T.Matrix4())))
  const models=new Map(view.models.map(m=>[m.node.id,m]))
  const parts=new Map(view.parts.map(p=>[p.node.id,p.root]))
  const used=new Set<string>(view.land.ids),assets=new Set<string>()
  const solids=new Set(site.obstacles.map(o=>o.id))
  for(const [index,n] of site.objects.entries()){
    progress?.('正在导出 '+(index+1)+' / '+site.objects.length+' · '+n.name.slice(0,20))
    const {id,sourceId,sample,name,group,note,locked,body:b}=n
    const model=models.get(id),root=parts.get(id)
    const matrix=model?.matrix??authored(n)
    const node:Placement={id,sourceId,sample,name,group,note,locked,kind:b.kind as Placement['kind'],
      collision:solids.has(id)?'solid':'none',...transform(matrix)}
    if(b.kind==='light')node.light=b
    else if(model&&b.kind==='prop'){
      assets.add(b.asset)
      node.mesh=await save(JSON.stringify([model.model.key,n.tint]),()=>model.model.parts,n.tint)
    }else if(root){
      root.traverse(o=>{if(o instanceof T.Mesh&&o.material.userData.materialId)used.add(o.material.userData.materialId)})
      node.mesh=await save(id,()=>localParts(root,matrix))
      if(b.kind==='shape'&&b.walkable)node.collision='floor'
      if(b.kind==='path')node.collision=['road','stairs','bridge'].includes(b.use)?'floor':b.use==='river'?'none':'solid'
    }else if(b.kind!=='patch')throw Error('缺少可见几何 '+id)
    nodes.push(node)
  }
  progress?.('正在整理素材来源')
  const response=await fetch('./data/credits.json')
  if(!response.ok)throw Error('素材署名文件读取失败')
  const credits=await response.json() as {kind:string,id:string}[]
  files['credits.json']=json({
    library:credits.filter(c=>c.kind==='models'?assets.has(c.id):c.kind==='textures'&&used.has(c.id)),
    custom:world.assets.filter(a=>assets.has(a.id)),
    generated:[...assets].filter(id=>site.library.get(id)?.source==='procedural')
      .map(id=>site.library.get(id)?.wildflower?{id,source:'MapStudio/renderer/wildflowers.ts',origin:'original'}:{id,source:'https://github.com/dgreenheck/ez-tree',license:'MIT',version:'1.1.0'})
  })
  const manifest=readExchange({
    format:'zaojing/exchange@1',coordinates:'RH_Y_UP_METRES_XYZW',id:world.id,title:world.title,
    worldSHA256:await digest(files['world.json']),creditsSHA256:await digest(files['credits.json']),
    navigationSHA256:markers?await digest(files['navigation.json']):undefined,markers:anchors,
    terrain:world.terrain,sky:world.sky,cameras:world.cameras,nodes,meshes:results,notes,
    // exchange@1 permits multiple volumes per source, no renderer or
    // diagnostic tags. Preserve all geometry and the original stable ID.
    obstacles:site.obstacles.map(({id,center,yaw,half,round,low,high})=>({id,center,yaw,half,round,low,high})),
    sun:{toward:lighting.dir.toArray(),color:lighting.sun.color.toArray(),intensity:lighting.sun.intensity},
    hemisphere:{sky:lighting.fill.color.clone().multiplyScalar(lighting.fill.intensity).toArray(),
      ground:lighting.fill.groundColor.clone().multiplyScalar(lighting.fill.intensity).toArray()},
  })
  files['manifest.json']=json(manifest)
  return files
}
