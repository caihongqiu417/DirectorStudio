import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

export const hash=data=>createHash('sha256').update(data).digest('hex')
const vec=(...a)=>new T.Vector3(...a)
const up=vec(0,1,0)

// Each author draws in metres. Transform once, then batch by material within one part.
function shape(draw){
  const bounds=new T.Box3(), batches=new Map()
  function mesh(material,geometry){
    const g=geometry.index?geometry.toNonIndexed():geometry
    if(!g.attributes.normal)g.computeVertexNormals()
    g.computeBoundingBox()
    bounds.union(g.boundingBox)
    if(!batches.has(material))batches.set(material,[])
    batches.get(material).push(g)
  }
  function span(mat,a,b,build){
    const start=vec(...a),end=vec(...b),delta=end.clone().sub(start)
    if(delta.length()<1e-5)throw Error('Empty span')
    const g=build(delta.length())
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,delta.normalize()))
    mesh(mat,g.translate(...start.lerp(end,.5).toArray()))
  }
  draw({
    mesh,
    box(mat,x,y,z,w,h,d,rx=0,ry=0,rz=0,bevel=0){
      const g=bevel?new RoundedBoxGeometry(w,h,d,1,Math.min(bevel,.45*Math.min(w,h,d))):new T.BoxGeometry(w,h,d)
      mesh(mat,g.applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(rx,ry,rz))).translate(x,y,z))
    },
    rod(mat,a,b,r,n=12,top=r){span(mat,a,b,h=>new T.CylinderGeometry(top,r,h,n))},
    beam(mat,a,b,w,d){span(mat,a,b,h=>new T.BoxGeometry(w,h,d))},
    prism(mat,points,z,d){
      const path=new T.Shape(points.map(([x,y])=>new T.Vector2(x,y)))
      mesh(mat,new T.ExtrudeGeometry(path,{depth:d,bevelEnabled:false}).translate(0,0,z-d/2))
    },
  })
  const shift=bounds.getCenter(vec()).negate()
  shift.y=-bounds.min.y
  return {batches,shift,originalSize:bounds.getSize(vec()).toArray()}
}

// Planar projection by geometric face, at a consistent texel density across neighbours.
// A dominant projection per triangle keeps bevels and cylinder caps non-degenerate.
function attributes(geometries,offset,repeatMetres){
  const pos=[],nor=[],uv=[],box=new T.Box3()
  const vertices=[vec(),vec(),vec()],edge=vec(),cross=vec(),normal=vec()
  for(const g of geometries){
    const {position:p,normal:n}=g.attributes
    for(let i=0;i<p.count;i+=3){
      vertices.forEach((v,k)=>v.fromBufferAttribute(p,i+k).add(offset))
      const [a,b,c]=vertices
      cross.subVectors(b,a).cross(edge.subVectors(c,a))
      if(cross.lengthSq()<1e-20)throw Error('Degenerate triangle')
      const {x,y,z}=cross
      const axis=Math.abs(x)>Math.abs(y)?(Math.abs(x)>Math.abs(z)?0:2):(Math.abs(y)>Math.abs(z)?1:2)
      vertices.forEach((v,k)=>{
        box.expandByPoint(v)
        pos.push(v.x,v.y,v.z)
        normal.fromBufferAttribute(n,i+k).normalize()
        nor.push(normal.x,normal.y,normal.z)
        const u=axis===0?-v.z*Math.sign(x):axis===1?v.x:v.x*Math.sign(z)
        const t=axis===1?v.z*Math.sign(y):-v.y
        uv.push(u/repeatMetres,t/repeatMetres)
      })
    }
  }
  return {pos,nor,uv,box}
}

function uint(n){const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
function pad(b,fill=0){return Buffer.concat([b,Buffer.alloc((-b.length)&3,fill)])}
function chunk(id,bytes){return Buffer.concat([uint(bytes.length),Buffer.from(id),bytes])}

// Compact static glTF profile. No external resources, node transforms or extensions.
export function encode(draw,cache,materials){
  const {batches,shift,originalSize}=shape(draw)
  const images=[],textures=[],views=[],accessors=[],mats=[],primitives=[],blocks=[],used=new Set()
  let size=0,triangles=0
  function block(data,target){
    views.push({buffer:0,byteLength:data.length,byteOffset:size,target})
    const bytes=pad(data)
    blocks.push(bytes)
    size+=bytes.length
    return views.length-1
  }
  function floats(values,dims=3,bounds){
    const data=new Float32Array(values)
    if(!data.every(Number.isFinite))throw Error('Non-finite attribute')
    const view=block(Buffer.from(data.buffer),34962)
    const limits=bounds?{min:bounds.min.toArray().map(Math.fround),max:bounds.max.toArray().map(Math.fround)}:{}
    return accessors.push({bufferView:view,componentType:5126,count:data.length/dims,type:'VEC'+dims,...limits})-1
  }
  function texture(key,suffix){
    const name=key+suffix+'.jpg'
    const existing=images.findIndex(i=>i.name===name)
    if(existing>=0)return {index:existing}
    const data=readFileSync(join(cache,name))
    if(materials[key]?.license!=='CC0-1.0'||hash(data)!==materials[key]?.embedded[name]?.sha256)throw Error('Unverified '+name)
    used.add(key)
    const source=images.push({name,mimeType:'image/jpeg',bufferView:block(data)})-1
    return {index:textures.push({source})-1}
  }
  for(const [mat,geometries] of batches){
    const [key,rgb]=mat.startsWith('#')?['',mat]:mat.split(':')
    if(!/^#[a-f0-9]{6}$/i.test(rgb))throw Error('Invalid material '+mat)
    const color=new T.Color(rgb)
    const pbr={baseColorFactor:[...color.toArray(),1],metallicFactor:key?materials[key].metallic:0,roughnessFactor:key?1:.66}
    const material={name:mat,pbrMetallicRoughness:pbr}
    if(key){
      pbr.baseColorTexture=texture(key,'')
      material.normalTexture={...texture(key,'-n'),scale:.58}
      material.occlusionTexture=pbr.metallicRoughnessTexture=texture(key,'-orm')
    }
    const {pos,nor,uv,box}=attributes(geometries,shift,key?materials[key].repeatM:1.5)
    triangles+=pos.length/9
    const attrs={POSITION:floats(pos,3,box),NORMAL:floats(nor),TEXCOORD_0:floats(uv,2)}
    primitives.push({attributes:attrs,material:mats.push(material)-1})
  }
  if(!used.size||triangles>12000)throw Error('Texture or triangle budget')
  const doc={asset:{version:'2.0',generator:'Zaojing modular workshop'},scene:0,scenes:[{nodes:[0]}],
    nodes:[{mesh:0}],meshes:[{primitives}],materials:mats,images,textures,bufferViews:views,accessors,buffers:[{byteLength:size}]}
  const json=chunk('JSON',pad(Buffer.from(JSON.stringify(doc)),32)),bin=chunk('BIN\0',Buffer.concat(blocks))
  const bytes=Buffer.concat([Buffer.from('glTF'),uint(2),uint(12+json.length+bin.length),json,bin])
  return {bytes,triangles,originalSize,shift:shift.toArray(),textures:[...used]}
}
