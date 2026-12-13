import {BoxGeometry,BufferGeometry,Color,IcosahedronGeometry,Vector3,Euler,Matrix4} from 'three'
import {normalComponent} from './slot-identity.js'
import type {Asset,XYZ} from '../../sdk/model.js'

// 原点取作者留的地面定位点。公共模型加载器会把模型移回包围盒底面中心，
// 因此同时返回原始偏移，由摆放端随实例的缩放和旋转一起补偿。
export type Part={asset:Asset,blob:Blob,center:XYZ,normals?:{offset:number,count:number}}

export class MeshData{
 private p:number[]=[]
 private c:number[]=[]
 private n:number[]=[]
 tri(a:XYZ,b:XYZ,c:XYZ,col:number,light=1,gradient?:number[],tones?:number[]){
  const normal=new Vector3(...b).sub(new Vector3(...a)).cross(new Vector3(...c).sub(new Vector3(...a)))
  if(normal.lengthSq()<1e-18)return
  normal.normalize()
  const color=new Color(col)
  for(const [j,v] of [a,b,c].entries()){
   this.p.push(...v)
   this.c.push(...(tones?new Color(tones[j]):color.clone()).multiplyScalar(light*(gradient?.[j]??1)).toArray().map(c=>Math.min(c,1)))
   this.n.push(...normal.toArray())
  }
 }
 private geometry(g:BufferGeometry,x:number,y:number,z:number,col:number,rx:number,ry:number,rz:number){
   if(g.index)g=g.toNonIndexed()
   g.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(rx,ry,rz,'YXZ'))).translate(x,y,z)
   const p=g.getAttribute('position')
   const at=(i:number):XYZ=>new Vector3().fromBufferAttribute(p,i).toArray()
   for(let j=0;j<p.count;j+=3)this.tri(at(j),at(j+1),at(j+2),col)
   g.dispose()
 }
 box(x:number,y:number,z:number,w:number,h:number,d:number,col:number,ry=0,rz=0,rx=0){
  this.geometry(new BoxGeometry(w,h,d),x,y,z,col,rx,ry,rz)
 }
 gem(x:number,y:number,z:number,w:number,h:number,d:number,col:number,ry=0,rz=0){
  this.geometry(new IcosahedronGeometry(1).scale(w,h,d),x,y,z,col,0,ry,rz)
 }
 // 环次序沿 X 正轴转向 Z 正轴，顶面朝上。可通过逐顶点缩放和偏移做出断崖
 drum(x:number,y:number,z:number,base:number,top:number,h:number,col:number,n=8,a=Math.PI/n,
      dx=0,dz=0,variation:number[]=[],cap=true){
  const ring=(r:number,u:number,v:number,level:number):XYZ[]=>Array.from({length:n},(_,i)=>{
   const k=a+i*Math.PI*2/n,s=r*(variation[i]??1)
   return [u+Math.cos(k)*s,level,v+Math.sin(k)*s]
  })
  const lo=ring(base,x,z,y),hi=ring(top,x+dx,z+dz,y+h)
  for(let i=0;i<n;i++){
   const j=(i+1)%n,L=1+.06*Math.sin(i*24.4)
   this.tri(lo[i],hi[i],hi[j],col,L,[.75,1,1])
   this.tri(lo[i],hi[j],lo[j],col,L,[.75,1,.75])
   if(cap){
    this.tri([x+dx,y+h,z+dz],hi[j],hi[i],col)
    this.tri([x,y,z],lo[i],lo[j],col,.58)
   }
  }
 }
 async part(name:string):Promise<Part>{
  const lo:XYZ=[Infinity,Infinity,Infinity],hi:XYZ=[-Infinity,-Infinity,-Infinity]
  const pos=new Float32Array(this.p)
  pos.forEach((v,i)=>{const a=i%3;lo[a]=Math.min(lo[a],v);hi[a]=Math.max(hi[a],v)})
  const height=hi[1]-lo[1],cx=(hi[0]+lo[0])/2,cz=(hi[2]+lo[2])/2
  if(!(height>=.005))throw Error(name+' 的模型高度不够')
  // GLB 仅存位置、法线和线性顶点色，不含外链贴图
  const arrays=[pos,Float32Array.from(this.n,normalComponent),new Float32Array(this.c)]
  const len=pos.byteLength,model={
   asset:{version:'2.0',generator:'Frontier Grid'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
   meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1,COLOR_0:2},material:0}]}],
   materials:[{pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:.9}}],
   buffers:[{byteLength:len*3}],
   bufferViews:arrays.map((_,i)=>({buffer:0,byteOffset:i*len,byteLength:len,target:34962})),
   accessors:arrays.map((_,i)=>({bufferView:i,componentType:5126,count:pos.length/3,type:'VEC3',...(i?{}:{min:lo,max:hi})}))
  }
  const json=new TextEncoder().encode(JSON.stringify(model)),size=(json.length+3)&~3
  const bytes=new Uint8Array(28+size+len*3),dv=new DataView(bytes.buffer)
  ;[0x46546c67,2,bytes.length,size,0x4e4f534a].forEach((v,i)=>dv.setUint32(4*i,v,true))
  bytes.fill(32,20,20+size);bytes.set(json,20)
  dv.setUint32(20+size,len*3,true);dv.setUint32(24+size,0x004e4942,true)
  arrays.forEach((a,i)=>bytes.set(new Uint8Array(a.buffer),28+size+len*i))
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
  const width=hi[0]-lo[0],depth=hi[2]-lo[2]
  return {normals:{offset:28+size+len,count:pos.length},center:[cx,lo[1],cz],blob:new Blob([bytes],{type:'model/gltf-binary'}),
    asset:{id:'fg_'+hash.slice(0,24),name,hash,height,radius:Math.hypot(width,depth)/2,
     bounds:{width:width/height,depth:depth/height,low:0},license:'项目原创',source:'本地程序建模 · Frontier Grid',tags:['微缩地景']}}
 }
}
