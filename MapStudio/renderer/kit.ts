import * as T from 'three'
import { deg } from '../sdk/geometry.js'
import type { World, Surface, XYZ } from '../sdk/model.js'

export const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
export type Finish = {color?:string,emission?:number,grain?:number,smooth?:number}
export type PBR = T.MeshStandardMaterial
type TextureSet={base:T.Texture,normal:T.Texture,orm:T.Texture}
const plain=new Set(['glass','bronze','canvas'])
const baseTint:Partial<Record<Surface,string>>={
  bronze:'#aa7d4e',glass:'#6d9398',canvas:'#d5b787',
}
export class TextureBank {
  private readonly sets=new Map<string,Promise<TextureSet>>()
  private readonly ready=new Map<string,TextureSet>()
  private readonly loader=new T.TextureLoader()
  async load(surface:Surface) {
    if(plain.has(surface))return
    const existing=this.sets.get(surface)
    if(existing)return existing
    const fetch=async(suffix:string)=>{
      const t=await this.loader.loadAsync('./data/textures/'+surface+suffix+'.jpg')
      t.wrapS=t.wrapT=T.RepeatWrapping
      t.anisotropy=8
      if(!suffix)t.colorSpace=T.SRGBColorSpace
      t.name=surface+suffix
      return t
    }
    const promise=Promise.all([fetch(''),fetch('-n'),fetch('-orm')]).then(([base,normal,orm])=>{
      const maps={base,normal,orm}
      this.ready.set(surface,maps)
      return maps
    })
    this.sets.set(surface,promise)
    return promise
  }
  get(surface:Surface){return this.ready.get(surface)}
  dispose(){for(const maps of this.ready.values())for(const t of Object.values(maps))t.dispose()}
}

/** Per-evaluation material pool. Textures outlive a preview, materials do not. */
export class Palette {
  readonly all=new Map<string,PBR>()
  readonly wet:number
  constructor(readonly world:World,readonly bank:TextureBank) { this.wet=world.sky.wet }
  async prepare(){
    const t=this.world.terrain
    const used=new Set<Surface>([t.ground,t.steep,t.high])
    for(const {body:b} of this.world.nodes) {
      if(b.kind==='building') {
        for(const f of [b.wall,b.trim,b.tiles,'stone','board','wood','ashlar','paving'] as const) used.add(f)
        if(b.frame==='portal')used.add('cement')
      }
      if('surface' in b)used.add(b.surface)
      if(b.kind==='path') for(const f of ['stone','wood','ashlar','board','paving'] as const) used.add(f)
    }
    await Promise.all([...used].map(k=>this.bank.load(k)))
  }
  finish(surface:Surface,tint='#ffffff',emission=0):PBR {
    const key=surface+'/'+tint+'/'+emission
    let mat=this.all.get(key)
    if(mat)return mat
    const maps=this.bank.get(surface)
    const shiny=surface==='metal'||surface==='bronze'
    const glass=surface==='glass', lamp=emission>0
    const color=new T.Color(tint).multiply(new T.Color(baseTint[surface]??'#ffffff'))
    // Scanned albedo already includes the material colour. Only darken
    // porous materials for wetness; keep stained or painted overrides local.
    if(maps&&!shiny)color.multiplyScalar(1-.22*this.wet)
    mat=new T.MeshStandardMaterial({
      name:key,color,side:T.DoubleSide,metalness:shiny?.73:glass?.34:.01,
      roughness:glass?.17:shiny?.55-.32*this.wet:.98-.5*this.wet,
      ...(maps?{map:maps.base,normalMap:maps.normal,roughnessMap:maps.orm,aoMap:maps.orm,
        aoMapIntensity:.8,normalScale:new T.Vector2(.89,.89)}:{}),
      emissive:lamp?new T.Color(tint):new T.Color(0),emissiveIntensity:emission,
    })
    mat.userData.materialId=surface
    this.all.set(key,mat)
    return mat
  }
  dispose(){for(const mat of this.all.values())mat.dispose()}
}

type Bin={pos:number[],uv:number[],color:number[],idx:number[]}
const sub=(a:XYZ,b:XYZ)=>Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])

/** Merge per finish rather than creating a draw for every window muntin. Vertices
 * still carry real metre UVs, per-edge occlusion and separate surface normals. */
export class Batch {
  private bins=new Map<T.Material,Bin>()
  private bin(mat:T.Material){
    if(!this.bins.has(mat))this.bins.set(mat,{pos:[],uv:[],color:[],idx:[]})
    return this.bins.get(mat)!
  }
  quad(mat:T.Material,a:XYZ,b:XYZ,c:XYZ,d:XYZ,repeat=2,shade=1,top=shade,offset=0){
    this.face(mat,[a,b,c,d],[0,offset,sub(a,b)/repeat,offset,sub(d,c)/repeat,offset+sub(a,d)/repeat,0,offset+sub(a,d)/repeat],[shade,shade,top,top])
  }
  face(mat:T.Material,points:XYZ[],uv:number[],shades?:number[]){
    const b=this.bin(mat),start=b.pos.length/3
    for(let i=0;i<points.length;i++){
      const p=points[i], value=shades?.[i]??1
      b.pos.push(p[0],p[1],p[2]);b.color.push(value,value,value)
      if(i>=2)b.idx.push(start,start+i-1,start+i)
    }
    b.uv.push(...uv)
  }
  box(mat:T.Material,center:XYZ,dims:XYZ,yaw=0,shade=1,repeat=2) {
    const q=new T.Quaternion().setFromAxisAngle(V(0,1,0),yaw*deg)
    this.block(mat,center,dims,q,shade,repeat)
  }
  beam(mat:T.Material,a:XYZ,b:XYZ,h:number,d=h,shade=1) {
    const axis=V(...b).sub(V(...a))
    if(axis.length()<1e-5)return
    const q=new T.Quaternion().setFromUnitVectors(V(1,0,0),axis.clone().normalize())
    this.block(mat,V(...a).lerp(V(...b),.5).toArray(),[axis.length(),h,d],q,shade,1.7)
  }
  block(mat:T.Material,center:XYZ,dims:XYZ,q:T.Quaternion,shade:number,repeat:number){
    const corners:XYZ[]=[],v=V(),o=V(...center)
    for(let i=0;i<8;i++)
      corners.push(v.set((i&1?.5:-.5)*dims[0],(i&2?.5:-.5)*dims[1],(i&4?.5:-.5)*dims[2]).applyQuaternion(q).add(o).toArray())
    const face=(a:number,b:number,c:number,d:number,bottom:number,top=bottom)=>
      this.quad(mat,corners[a],corners[b],corners[c],corners[d],repeat,bottom*shade,top*shade)
    face(4,5,7,6,.8,1);face(1,0,2,3,.8,1)
    face(0,4,6,2,.8,1);face(5,1,3,7,.8,1)
    face(6,7,3,2,1);face(0,1,5,4,.68)
  }
  cylinder(mat:T.Material,base:XYZ,r:number,h:number,n=10,r2=r,shade=1) {
    const [x,y,z]=base
    for(let i=0;i<n;i++){
      const pt=(j:number,d:number,radius:number):XYZ=>[x+Math.cos(j*Math.PI*2/n)*radius,y+d,z+Math.sin(j*Math.PI*2/n)*radius]
      const a=pt(i,0,r),b=pt(i+1,0,r),c=pt(i+1,h,r2),d=pt(i,h,r2)
      this.quad(mat,b,a,d,c,1.8,.7*shade,shade)
      this.face(mat,[[x,y+h,z],c,d],[0,0,r2,0,r2,r2])
      this.face(mat,[base,a,b],[0,0,r,0,r,r])
    }
  }
  emit(name:string) {
    const root=new T.Group()
    root.name=name
    for(const [mat,b] of this.bins) {
      const g=new T.BufferGeometry()
      g.setIndex(b.idx)
      g.setAttribute('position',new T.Float32BufferAttribute(b.pos,3))
      g.setAttribute('uv',new T.Float32BufferAttribute(b.uv,2))
      g.setAttribute('color',new T.Float32BufferAttribute(b.color,3))
      g.computeVertexNormals()
      mat.vertexColors=true
      const mesh=new T.Mesh(g,mat)
      mesh.name=mat.name
      mesh.castShadow=mesh.receiveShadow=true
      root.add(mesh)
    }
    return root
  }
}

/** Anything marked shared belongs to an asset cache or environment, never to
 * an individual scene. Generated meshes and instance buffers belong to the scene. */
export function disposeGeometry(root:T.Object3D) {
  const geometries=new Set<T.BufferGeometry>()
  root.traverse(child=>{
    if(child instanceof T.InstancedMesh)child.dispose()
    if(child instanceof T.Mesh&&!child.geometry.userData.shared)geometries.add(child.geometry)
  })
  for(const g of geometries)g.dispose()
}
