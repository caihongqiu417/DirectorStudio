import { zip, unzip, strToU8, strFromU8 } from 'fflate'
import { measureTops, readWorld, type World, type Asset, type Board, makeId, type View } from '../sdk/index.js'
import { validateGLB, type Media } from '../renderer/glb.js'
import { Box3, Mesh, Texture, Vector3, type Group, type Material } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

import {projectExtensions,assemblyBytes,assemblyView,type Extensions} from './project-layers.js'
export type Project={world:World,media:Media,extensions?:Extensions}
export const clean=(name:string)=>name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').trim().slice(0,108)||'地图'
export async function digest(bytes:ArrayBuffer){
  const buffer=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(buffer),x=>x.toString(16).padStart(2,'0')).join('')
}

export function download(blob:Blob,filename:string){
  const url=URL.createObjectURL(blob)
  const a=document.createElement('a')
  a.href=url;a.download=filename
  document.body.appendChild(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export const json=(v:unknown)=>new Blob([JSON.stringify(v,null,2)],{type:'application/json'})
export function archive(files:Record<string,Uint8Array>):Promise<Blob>{
  return new Promise((resolve,reject)=>zip(files,{level:3},(e,data)=>{
    if(e)reject(e)
    else resolve(new Blob([data as Uint8Array<ArrayBuffer>],{type:'application/zip'}))
  }))
}
async function expand(data:ArrayBuffer):Promise<Record<string,Uint8Array>>{
  let size=0
  return new Promise((ok,no)=>unzip(new Uint8Array(data),{filter:entry=>{
    size+=entry.originalSize
    return size<=1024**3
  }},(e,files)=>{
    if(e)no(e)
    else if(size>1024**3)no(Error('工程解压后超过 1 GiB。'))
    else ok(files)
  }))
}
export function referenced(world:World,media:Media) {
  const used:Media=new Map()
  for(const entry of [...world.assets,...world.boards]){
    const blob=media.get(entry.hash)
    if(!blob)throw Error('缺少附件 '+entry.name)
    used.set(entry.hash,blob)
  }
  return used
}
export async function saveProject(world:World,media:Media,extensions?:Extensions){
  assemblyView(world,assemblyBytes(extensions))
  const files:Record<string,Uint8Array>={'world.json':strToU8(JSON.stringify(world,null,2))}
  for(const [name,data] of extensions??[])files[name]=data.slice()
  for(const [key,blob] of referenced(world,media)) files['media/'+key]=new Uint8Array(await blob.arrayBuffer())
  return archive(files)
}
/** Same validation for archive members and individual library files. */
export async function checkedMedia(entry:Asset|Board,content:ArrayBuffer){
  if(await digest(content)!==entry.hash)throw Error('附件校验失败 '+entry.name)
  if('license' in entry)validateGLB(content)
  return new Blob([content],{type:'license' in entry?'model/gltf-binary':'image/png'})
}
export async function openProject(file:File):Promise<Project>{
  const data=await file.arrayBuffer()
  if(file.name.endsWith('.json')){
    const world=readWorld(JSON.parse(new TextDecoder().decode(data)))
    return {world,media:referenced(world,new Map())}
  }
  const files=await expand(data)
  if(!files['world.json'])throw Error('请打开含 world.json 的造境工程。')
  const world=readWorld(JSON.parse(strFromU8(files['world.json'])))
  const media:Media=new Map()
  for(const entry of [...world.boards,...world.assets]){
    const bytes=files['media/'+entry.hash]
    if(!bytes)throw Error('缺少 '+entry.name)
    const content=Uint8Array.from(bytes).buffer
    media.set(entry.hash,await checkedMedia(entry,content))
  }
  const extensions=projectExtensions(files)
  assemblyView(world,assemblyBytes(extensions))
  return {world,media,extensions}
}

export type AssetDraft={asset:Asset,model:Group,blob:Blob,width:number,depth:number,skippedTops?:boolean,release:()=>void}
/** The dialog owns the decoded scene. Only the original bytes and confirmed
 * catalogue entry survive approval. Imported assemblies retain all nodes. */
export async function assetFrom(file:Blob,name:string,source='本机导入'):Promise<AssetDraft>{
  const bytes=await file.arrayBuffer(),hash=await digest(bytes)
  validateGLB(bytes)
  const {scene:model}=await new GLTFLoader().parseAsync(bytes,'')
  model.updateMatrixWorld(true)
  const meshes:Mesh[]=[]
  model.traverse(o=>{if(o instanceof Mesh)meshes.push(o)})
  const release=()=>{
    const materials=new Set<Material>(),textures=new Set<Texture>()
    for(const m of meshes){
      m.geometry.dispose()
      for(const mat of [m.material].flat())materials.add(mat)
    }
    for(const mat of materials){
      for(const v of Object.values(mat))if(v instanceof Texture)textures.add(v)
      mat.dispose()
    }
    for(const t of textures){t.dispose();if(t.image instanceof ImageBitmap)t.image.close()}
  }
  try{
    const bounds=new Box3().setFromObject(model,true),center=bounds.getCenter(new Vector3())
    const {x:width,y:height,z:depth}=bounds.getSize(new Vector3())
    if(!height||!Number.isFinite(height)||!meshes.length)throw Error('没有可用的静态立体模型。')
    // Compute a circular footprint that still covers corners after rotation.
    let radius=0
    const p=new Vector3()
    for(const mesh of meshes){
      const points=mesh.geometry.getAttribute('position')
      for(let i=0;i<points.count;i++){
        p.fromBufferAttribute(points,i).applyMatrix4(mesh.matrixWorld)
        radius=Math.max(radius,Math.hypot(p.x-center.x,p.z-center.z))
      }
    }
    if(!radius||!Number.isFinite(radius))throw Error('模型底面尺寸无效。')
    // Store shape independently of the height picked in the import preview.
    // An imported mesh rests on its lowest point and is centred in X/Z.
    function* triangles(){
      for(const mesh of meshes){
        const index=mesh.geometry.index,points=mesh.geometry.getAttribute('position')
        const point=(i:number)=>p.fromBufferAttribute(points,index?index.getX(i):i)
          .applyMatrix4(mesh.matrixWorld).sub(origin).divideScalar(height).toArray()
        for(let i=0;i+2<(index?.count??points.count);i+=3)yield [point(i),point(i+1),point(i+2)] as const
      }
    }
    const origin=new Vector3(center.x,bounds.min.y,center.z)
    let skippedTops=false
    const tops=measureTops(triangles(),()=>{skippedTops=true})
    const asset:Asset={hash,...(tops.length?{tops}:{}),id:'glb_'+hash.slice(0,20),name:clean(name.replace(/\.glb$/i,'')),height,radius,
      bounds:{width:width/height,depth:depth/height,low:0},source,license:'未注明',tags:[]}
    return {asset,blob:file,model,width,depth,skippedTops,release}
  }catch(e){release();throw e}
}
export async function imageCanvas(file:Blob,longest:number){
  const image=await createImageBitmap(file)
  const f=Math.min(1,longest/Math.max(image.width,image.height))
  const work=document.createElement('canvas')
  work.width=Math.max(1,Math.round(image.width*f));work.height=Math.max(1,Math.round(image.height*f))
  const ctx=work.getContext('2d')!
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(image,0,0,work.width,work.height);image.close()
  return work
}
export async function boardFrom(file:Blob,name:string,media:Media,role:Board['role']='style',camera?:View):Promise<Board>{
  const c=await imageCanvas(file,4096)
  const png=await new Promise<Blob>((ok,no)=>c.toBlob(x=>x?ok(x):no(Error('无法读取图像')),'image/png'))
  const hash=await digest(await png.arrayBuffer())
  media.set(hash,png)
  return {id:makeId('ref'),name:clean(name),hash,role,angle:'',camera,width:c.width,height:c.height,pins:[]}
}

/** One committed revision at a time. Preview data and provider credentials are
 * never written to browser recovery storage. Explicit save creates a portable zip. */
async function database():Promise<IDBDatabase>{
  const req=indexedDB.open('zaojing-workspace',1)
  return new Promise((ok,no)=>{
    req.onupgradeneeded=()=>req.result.createObjectStore('projects')
    req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error)
  })
}
export async function autosave(world:World,media:Media,extensions?:Extensions) {
  assemblyView(world,assemblyBytes(extensions))
  const db=await database()
  const saved={world,media:referenced(world,media),extensions}
  return new Promise<void>((ok,no)=>{
    const tx=db.transaction('projects','readwrite')
    tx.objectStore('projects').put(saved,'last')
    tx.oncomplete=()=>{db.close();ok()};tx.onabort=()=>{db.close();no(tx.error)}
  })
}
export async function recover():Promise<Project|undefined> {
  const db=await database()
  const saved=await new Promise<Project|undefined>((ok,no)=>{
    const req=db.transaction('projects').objectStore('projects').get('last')
    req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error)
  })
  db.close()
  if(saved){
    const world=readWorld(saved.world)
    assemblyView(world,assemblyBytes(saved.extensions))
    return {world,media:saved.media,extensions:saved.extensions}
  }
}
