import { Euler, Quaternion } from 'three'
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { unzipSync } from 'fflate'
import { check, unique, pose, vector, rad, normal } from './space.mjs'
import { decodeMesh } from './mesh.mjs'
import { director } from './director.mjs'

export const digest = bytes=>createHash('sha256').update(bytes).digest('hex')
const json = data=>JSON.parse(new TextDecoder().decode(data))
const pattern = /^[a-f0-9]{64}$/
const limit = 384*1024*1024
async function read(path) {
  check((await stat(path)).size<=limit,'File exceeds scene import limit')
  return readFile(path)
}

async function openProject(path) {
  if ((await stat(path)).isDirectory()) path=join(path,'manifest.json')
  const bytes=await read(path)
  if (bytes.readUInt32LE(0)!==0x04034b50)
    return {bytes,name:basename(path),get:name=>read(join(dirname(path),name))}
  let budget=limit
  const names=new Set()
  const entries=unzipSync(bytes,{filter:({name,originalSize})=>{
    if (!/^(project\.director|package\.sha256|Credits\/Zaojing(Stage|Parts)?\.txt|manifest\.json|credits\.json|navigation\.json|world\.json|Models\/[0-9a-f]{64}\.glb)$/.test(name)) return false
    check(!names.has(name) && (budget-=originalSize)>=0,'Duplicate archive entry or oversized package')
    names.add(name)
    return true
  }})
  const worldOnly=entries['world.json'] && !entries['project.director'] && !entries['manifest.json']
  check(worldOnly || !!entries['project.director']!==!!entries['manifest.json'],'Expected Director, world or exchange archive')
  if (entries['project.director']) {
    check(entries['package.sha256'],'No package digest')
    const hashes=new Map(new TextDecoder().decode(entries['package.sha256']).trim().split(/\r?\n/).map(l=>[l.slice(66),l.slice(0,64)]))
    for (const [name,data] of Object.entries(entries)) if (name!=='package.sha256')
      check(hashes.get(name)===digest(data),'Package hash mismatch '+name)
  }
  return {bytes:entries['project.director']??entries['manifest.json']??entries['world.json'],name:basename(path),archive:entries,
    get:name=>{check(entries[name],'Missing '+name); return entries[name]}}
}

async function exchange(scene,m,project,readMesh) {
  check(m.coordinates==='RH_Y_UP_METRES_XYZW','Wrong coordinate system')
  for (const [name,sha] of [['world',m.worldSHA256],['credits',m.creditsSHA256],['navigation',m.navigationSHA256]]) {
    if (!sha && name==='navigation') continue
    const bytes=await project.get(name+'.json')
    check(digest(bytes)===sha,'Hash mismatch '+name)
    if (name==='world') check(json(bytes).id===m.id,'Wrong world')
    if (name==='navigation') check(json(bytes).worldId===m.id,'Wrong navigation world')
  }
  scene.worldId=m.id
  Object.assign(scene.source,{worldSHA256:m.worldSHA256,creditsSHA256:m.creditsSHA256,navigationSHA256:m.navigationSHA256})
  const records=new Map(m.meshes.map(mesh=>[mesh.hash,mesh]))
  check(records.size===m.meshes.length,'Duplicate mesh records')
  unique(m.nodes,'node')
  scene.markers=(m.markers??[]).map(a=>({id:a.id,position:vector(a.translation),tags:a.tags}))
  const byId=new Map()
  for (const [i,n] of m.nodes.entries()) {
    if (!n.mesh) { check(['light','patch'].includes(n.kind) && n.collision==='none','Missing mesh '+n.id); continue }
    const record=records.get(n.mesh)
    check(record && ['floor','solid','none'].includes(n.collision),'Bad reference '+n.id)
    const geometry=await readMesh(n.mesh)
    check(geometry.triangles===record.triangles && geometry.bytes===record.bytes,'GLB metadata mismatch '+n.id)
    const body={id:n.id,name:n.name,kind:n.kind,collision:n.collision,geometry:n.mesh,
      ...pose(n.translation,n.rotation,n.scale),source:{path:'/nodes/'+i,id:n.sourceId,sample:n.sample,locked:n.locked,group:n.group},
      anchors:geometry.sockets,proxies:[],mass:null}
    scene.bodies.push(body)
    byId.set(n.id,body)
  }
  obstacles(byId,m.obstacles,'manifest')
}

function obstacles(byId,rows,origin) {
  for (const [i,o] of rows.entries()) {
    const body=byId.get(o.id)
    check(body && body.collision!=='none','Orphan obstacle '+o.id)
    const angle=o.yaw*rad/2, [x,z]=o.center
    body.proxies.push({kind:o.round?'cylinder':'box',origin:origin+'/obstacles/'+i,
      position:[x,(o.low+o.high)/2,z],rotation:[0,Math.sin(angle),0,Math.cos(angle)],
      size:[2*o.half[0],o.high-o.low,2*(o.round?o.half[0]:o.half[1])]})
  }
}

function authored(scene,doc,sdk) {
  const site=sdk.compile(sdk.readWorld(doc))
  const solids=new Set(site.obstacles.map(o=>o.id))
  const byId=new Map()
  scene.worldId=site.world.id
  scene.source.worldSHA256=scene.source.sha256
  scene.warnings.push('SDK layout and proxies only. Supply matching exchangePath for visible mesh, terrain and markers.')
  for (const n of site.objects) {
    const b=n.body
    if (['light','patch'].includes(b.kind)) continue
    const item=b.kind==='prop'?site.library.get(b.asset):null
    const ratio=item && b.height?b.height/item.height:1
    const angles=n.rotation.map(a=>a*rad)
    const t=pose(n.position,new Quaternion().setFromEuler(new Euler(...angles,'YXZ')),n.scale.map(s=>s*ratio))
    let collision=solids.has(n.id)?'solid':'none'
    if ((b.kind==='shape' && b.walkable) || (b.kind==='path' && ['road','bridge','stairs'].includes(b.use))) collision='floor'
    const anchors=(item?sdk.supportSurfaces(n,site.library):[]).map((top,i)=>({
      id:'@support/'+i,kind:'support',local:top.center.map(k=>k*item.height),normal:[0,1,0],
      size:[top.width*item.height,top.depth*item.height],origin:'sdk/supportSurfaces/'+i
    }))
    const body={id:n.id,name:n.name,kind:b.kind,source:{id:n.sourceId,sample:n.sample,locked:n.locked,
      group:n.group,asset:b.asset,rest:n.rest,anchor:n.anchor},geometry:null,anchors,collision,proxies:[],mass:null,...t}
    byId.set(body.id,body)
    scene.bodies.push(body)
  }
  obstacles(byId,site.obstacles,'sdk')
}

// 单独安装时可从宿主传入 SDK。仓库内保留地图编辑器的本地构建入口
async function worldSDK() {
  const local = new URL('../../dist/sdk/index.js', import.meta.url)
  if (existsSync(local)) return import(local.href)
  let entry
  try { entry = import.meta.resolve('@director-studio/world-sdk') }
  catch (cause) {
    throw new Error('Reading a raw world requires loadScene(path, {sdk}) or @director-studio/world-sdk. Exchange packages can be opened directly.', {cause})
  }
  return import(entry)
}

export async function loadScene(path,{catalog={},fps=24,exchangePath,sdk}={}) {
  const project=await openProject(path), doc=json(project.bytes)
  const isMap=doc.format==='zaojing/exchange@1'
  const isWorld=doc.format==='zaojing/world@1'
  if (exchangePath) {
    check(isWorld,'exchangePath requires a Zaojing world')
    const linked=await loadScene(exchangePath,{fps})
    check(linked.source.kind==='exchange' && linked.source.worldSHA256===digest(project.bytes) &&
      linked.worldId===doc.id,'Exchange does not match the saved world')
    const layout=await loadScene(path,{fps,sdk})
    const index=new Map(linked.bodies.map(b=>[b.id,b]))
    for (const n of layout.bodies) {
      const b=index.get(n.id)
      check(b && b.source.id===n.source.id,'Missing source node '+n.id)
      const dot=b.rotation.reduce((sum,x,i)=>sum+x*n.rotation[i],0)
      const close=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<1e-5)
      check(close(b.position,n.position) && close(b.scale,n.scale) && Math.abs(dot)>1-1e-7,'SDK pose mismatch '+b.id)
      b.anchors=[...b.anchors,...n.anchors]
      unique(b.anchors,'linked anchor')
      b.source={...n.source,...b.source}
    }
    linked.source.project=project.name
    linked.source.layoutRevision=layout.revision
    linked.revision=digest(linked.revision+layout.revision)
    return linked
  }
  const stage=project.archive?.['Credits/ZaojingStage.txt']
  const source={name:project.name,kind:isMap?'exchange':isWorld?'world':'director',sha256:digest(project.bytes)}
  if (stage) source.stageSHA256=digest(stage)
  if (!isMap && Object.keys(catalog).length) source.catalogSHA256=digest(JSON.stringify(catalog))
  const scene={format:'cine/scene@1',coordinates:'RH_Y_UP_METRES_XYZW',source,title:doc.title,fps,
    duration:null,cast:[],bodies:[],meshes:{},markers:[],events:[],interactions:[],warnings:[]}
  async function readMesh(hash) {
    check(pattern.test(hash),'Bad mesh hash')
    if (!scene.meshes[hash]) {
      const bytes=await project.get('Models/'+hash+'.glb')
      check(digest(bytes)===hash,'GLB hash mismatch '+hash)
      scene.meshes[hash]={...decodeMesh(bytes,hash),bytes:bytes.length}
    }
    return scene.meshes[hash]
  }
  if (isMap) await exchange(scene,doc,project,readMesh)
  else if (isWorld) authored(scene,doc,sdk??await worldSDK())
  else await director(scene,doc,stage?json(stage):null,readMesh,catalog)
  unique(scene.bodies,'body')
  unique(scene.markers,'marker')
  check(Number.isFinite(scene.fps) && scene.fps>0,'Invalid fps')
  for (const b of scene.bodies) {
    unique(b.anchors,'anchor')
    b.anchors=b.anchors.map(a=>({...a,local:vector(a.local),normal:normal(a.normal)}))
    b.material={friction:null,restitution:null,origin:'unspecified'}
    const mesh=scene.meshes[b.geometry]
    b.surfaces=mesh?.primitives.map((p,i)=>({id:b.id+'/surface/'+i,primitive:i,triangles:p.indices.length/3,
      material:p.material,origin:'mesh',role:b.collision}))??[]
    for (const [i,p] of b.proxies.entries()) {
      p.id=b.id+'/proxy/'+i
      check(vector(p.size).every(x=>x>=0),'Invalid proxy extents')
      if (!p.local) pose(p.position,p.rotation)
      else vector(p.local)
    }
    if (b.collision==='solid' && !b.proxies.length) scene.warnings.push('No primitive proxy '+b.id)
  }
  const {name,...identity}=source
  if (isWorld) identity.compiled=digest(JSON.stringify(scene.bodies))
  scene.revision=digest(JSON.stringify(identity))
  return scene
}
