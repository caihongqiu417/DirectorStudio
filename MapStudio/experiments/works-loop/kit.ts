import * as T from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import type {Asset,XYZ} from '../../sdk/model.js'

export type Module={asset:Asset,blob:Blob,mesh:T.Group}
export type Kit=Map<string,Module>
const zero:XYZ=[0,0,0]
export class Fabricator {
  private bins=new Map<string,T.BufferGeometry[]>()
  private add(g:T.BufferGeometry,paint:string,at:XYZ,q:T.Quaternion){
    const finish=paint[0]==='!'?'lamp':paint[0]==='*'?'metal':'enamel'
    const color=new T.Color('#'+paint.replace(/^[!*]/,''))
    const c=new Float32Array(g.attributes.position.count*3)
    for(let i=0;i<c.length;i+=3)color.toArray(c,i)
    g.setAttribute('color',new T.BufferAttribute(c,3))
    g.applyQuaternion(q).translate(...at)
    if(!this.bins.has(finish))this.bins.set(finish,[])
    this.bins.get(finish)!.push(g)
  }
  box(c:string,p:XYZ,size:XYZ,rotation:XYZ=zero){
    this.add(new T.BoxGeometry(...size),c,p,new T.Quaternion().setFromEuler(new T.Euler(...rotation,'YXZ')))
  }
  drum(c:string,p:XYZ,r:number,h:number,top=r,sides=24){
    this.add(new T.CylinderGeometry(top,r,h,sides),c,p,new T.Quaternion())
  }
  beam(c:string,a:XYZ,b:XYZ,w:number,depth?:number){
    const dir=new T.Vector3(...b).sub(new T.Vector3(...a))
    const centre=new T.Vector3(...a).addScaledVector(dir,.5).toArray()
    const geo=depth?new T.BoxGeometry(w,dir.length(),depth):new T.CylinderGeometry(w/2,w/2,dir.length(),10)
    this.add(geo,c,centre,new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir.normalize()))
  }
  async build(code:string,name:string,port?:[number,number]):Promise<Module>{
    const mesh=new T.Group()
    for(const [type,parts] of this.bins){
      const shape=mergeGeometries(parts)
      const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:type==='metal'?.37:.68,
        metalness:type==='metal'?.62:.12,emissive:type==='lamp'?0xffb54a:0,emissiveIntensity:1.7})
      mat.name=type
      const m=new T.Mesh(shape,mat)
      m.castShadow=m.receiveShadow=true
      mesh.add(m)
      for(const part of parts)part.dispose()
    }
    const box=new T.Box3().setFromObject(mesh,true),mid=box.getCenter(new T.Vector3())
    if(Math.max(Math.abs(mid.x),Math.abs(mid.z),Math.abs(box.min.y))>.001)
      throw Error(code+' 支点偏移 '+[mid.x,box.min.y,mid.z])
    const {x,y,z}=box.getSize(new T.Vector3())
    const bytes=await new GLTFExporter().parseAsync(mesh,{binary:true}) as ArrayBuffer
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),i=>i.toString(16).padStart(2,'0')).join('')
    const asset:Asset={id:'wl_'+code,name,hash,height:y,radius:Math.hypot(x,z)*.5,
      bounds:{width:x/y,depth:z/y,low:0},source:'造境 · 原创参数化建模',license:'项目自制',tags:['工业'],
      ...(port?{portal:{width:port[0]/y,height:port[1]/y}}:{})}
    return {mesh,blob:new Blob([bytes],{type:'model/gltf-binary'}),asset}
  }
}
