import {BufferGeometry, Float32BufferAttribute, Color} from 'three'
import type {XYZ,Asset} from '../../sdk/model.js'

/** Small, self-contained static meshes with linear vertex colours. Emit one
 * aligned GLB buffer. World files keep each prototype once by SHA-256. */
export class MeshBuilder {
  uv:number[]=[]
  constructor(readonly mask?:Uint8Array){}
  points:number[]=[]
  colors:number[]=[]
  tri(a:XYZ,b:XYZ,c:XYZ,hex:number,shades:XYZ=[1,1,1],uv=[.3,.5,.3,.5,.3,.5]){
    const rgb=new Color(hex)
    this.points.push(...a,...b,...c)
    if(this.mask)this.uv.push(...uv)
    for(const f of shades)this.colors.push(rgb.r*f,rgb.g*f,rgb.b*f)
  }
  quad(a:XYZ,b:XYZ,c:XYZ,d:XYZ,hex:number,lo=1,hi=lo){
    this.tri(a,b,c,hex,[lo,lo,hi])
    this.tri(a,c,d,hex,[lo,hi,hi])
  }
  async pack(id:string,name:string,source:string,radius?:number){
    const geo=new BufferGeometry()
    geo.setAttribute('position',new Float32BufferAttribute(this.points,3))
    geo.computeBoundingBox();geo.computeVertexNormals()
    const box=geo.boundingBox!,min=box.min.toArray(),max=box.max.toArray()
    const count=this.points.length/3,span=count*12
    const mask=this.mask,offset=span*3+count*8,len=mask?offset+Math.ceil(mask.length/4)*4:span*3
    const json={
      asset:{version:'2.0',generator:'MapStudio · vertex mesh'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,name}],
      meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1,COLOR_0:2,...(mask?{TEXCOORD_0:3}:{})},material:0}]}],
      materials:[{doubleSided:true,...(mask?{alphaMode:"MASK",alphaCutoff:.43}:{}),pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:.92,...(mask?{baseColorTexture:{index:0}}:{})}}],
      accessors:[...[0,1,2].map(i=>({bufferView:i,componentType:5126,count,type:'VEC3',...(!i?{min,max}:{})})),...(mask?[{bufferView:3,componentType:5126,count,type:'VEC2'}]:[])],
      bufferViews:[...[0,1,2].map(i=>({buffer:0,byteOffset:i*span,byteLength:span,target:34962})),
        ...(mask?[{buffer:0,byteOffset:span*3,byteLength:count*8,target:34962},{buffer:0,byteOffset:offset,byteLength:mask.length}]:[])],
      ...(mask?{images:[{bufferView:4,mimeType:'image/png'}],textures:[{source:0}]}:{}),
      buffers:[{byteLength:len}]
    }
    const metadata=new TextEncoder().encode(JSON.stringify(json))
    const chunk=Math.ceil(metadata.length/4)*4,bytes=new ArrayBuffer(28+chunk+len)
    new Uint32Array(bytes,0,5).set([0x46546c67,2,bytes.byteLength,chunk,0x4e4f534a])
    new Uint8Array(bytes,20,chunk).fill(32).set(metadata)
    new Uint32Array(bytes,20+chunk,2).set([len,0x004e4942])
    const data=new Float32Array(bytes,28+chunk)
    data.set(this.points);data.set(geo.attributes.normal.array,this.points.length);data.set(this.colors,2*this.points.length)
    if(mask){
      data.set(this.uv,this.points.length*3)
      new Uint8Array(bytes,28+chunk+offset).set(mask)
    }
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
    const height=max[1]-min[1],width=max[0]-min[0],depth=max[2]-min[2]
    const asset:Asset={id,name,height,radius:radius??Math.hypot(width,depth)/2,hash,source,license:'本工程原创程序几何，随工程提供源码',tags:[],
      ...(!radius?{bounds:{width:width/height,depth:depth/height,low:0}}:{})}
    geo.dispose()
    return {asset,blob:new Blob([bytes],{type:'model/gltf-binary'})}
  }
}
