import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {unzipSync} from 'fflate'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {readLayers,blend,side} from './layers.ts'
import {Chart} from './receivers.ts'
import {compile} from '../../sdk/compiler.ts'
import * as T from 'three'
const base=join(process.env.USERPROFILE,'Documents','ZaojingReview','SurfacePlay-1213')
Object.assign(process.env,{TEMP:base,TMP:base})
for(const name of ['author2/roof','old2/mountain']){
 const path=join(base,name),b=await readFile(path+'.glb')
 const end=20+b.readUInt32LE(12)
 const g=JSON.parse(b.toString('utf8',20,end)),bin=b.subarray(end+8)
 const entries=unzipSync(await readFile(path+'.zaojing'))
 const world=JSON.parse(new TextDecoder().decode(entries['world.json']))
 const site=compile(world)
 const state=readLayers(world.id,new Map(Object.entries(entries)))
 const key=(face,x,y)=>JSON.stringify([face.owner,face.geometry,x,y])
 const tiles=new Map()
 for(const s of state.strokes.slice(0,state.cursor))for(const t of s.tiles){
   const id=key(s.face,t.x,t.y)
   if(!tiles.has(id))tiles.set(id,new Uint8ClampedArray(side*side*4))
   const dst=tiles.get(id)
   blend(dst,dst,s.brush,t.alpha)
 }
 const scene=g.scenes[g.scene]
 assert.equal(scene.extras.world,world.id)
 assert.equal(scene.extras.lift,.001)
 let alphaErrors=0,pixels=0,triangles=0,maxUVError=0
 function attr(index,i,k){
   const a=g.accessors[index],v=g.bufferViews[a.bufferView],step=a.type==='VEC3'?3:2
   return bin.readFloatLE((v.byteOffset??0)+(a.byteOffset??0)+i*(v.byteStride??step*4)+4*k)
 }
 for(const n of g.nodes){
   const dst=tiles.get(key(n.extras,...n.extras.tile))
   const p=g.meshes[n.mesh].primitives[0]
   const mat=g.materials[p.material],map=mat.pbrMetallicRoughness.baseColorTexture.index
   assert.equal(mat.alphaMode,'BLEND')
   const image=g.images[g.textures[map].source]
   assert.equal(image.mimeType,'image/png')
   const v=g.bufferViews[image.bufferView]
   // GLB buffer views may carry 0..3 alignment bytes after the PNG.
   const padded=bin.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength)
   const input=padded.subarray(0,padded.lastIndexOf('IEND')+8)
   assert.ok(padded.length-input.length<=3)
   const bytes=execFileSync('ffmpeg',['-loglevel','error','-threads','1','-i','pipe:0','-frames:v','1','-pix_fmt','rgba','-f','rawvideo','pipe:1'],{input})
   assert.equal(bytes.length,dst.length)
   for(let j=3;j<bytes.length;j+=4){
     pixels++
     if(bytes[j]!==dst[j])alphaErrors++
   }
   const uv=g.accessors[p.attributes.TEXCOORD_0],xyz=g.accessors[p.attributes.POSITION]
   assert.ok(uv.min.every(x=>x>=-1e-6)&&uv.max.every(x=>x<=1.000001))
   assert.ok([...xyz.min,...xyz.max].every(Number.isFinite))
   const face=state.strokes.find(s=>s.face.geometry===n.extras.geometry&&s.face.owner===n.extras.owner).face
   const mesh=new T.Mesh(),node=site.byId.get(face.owner)
   if(node){
     assert.ok(node.body.kind==='shape'||node.body.kind==='building')
     mesh.position.fromArray(node.position);mesh.scale.fromArray(node.scale)
     mesh.rotation.set(...node.rotation.map(v=>v*Math.PI/180),'YXZ')
   }
   mesh.updateMatrixWorld()
   const chart=new Chart(face,{mesh,owner:face.owner,geometry:face.geometry},world.terrain.span)
   for(let i=0;i<xyz.count;i++){
     const vec=id=>new T.Vector3(...[0,1,2].map(k=>attr(id,i,k)))
     const point=vec(p.attributes.POSITION).addScaledVector(vec(p.attributes.NORMAL),-.001).applyMatrix4(chart.worldToChart)
     for(const k of [0,1])maxUVError=Math.max(maxUVError,Math.abs(point.getComponent(k)/2-n.extras.tile[k]-attr(p.attributes.TEXCOORD_0,i,k)))
   }
   triangles+=xyz.count/3
 }
 const result={name,triangles,pixels,alphaErrors,maxUVError,tiles:g.nodes.length,bytes:b.byteLength,world:world.id}
 console.log(result)
 assert.ok(maxUVError<1e-5)
 assert.equal(alphaErrors,0);assert.equal(tiles.size,g.nodes.length)
 await writeFile(path+'-audit.json',JSON.stringify(result,null,2))
}
