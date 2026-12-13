import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { wildflower } from './wildflowers.js'
import { Tree,TreePreset } from '@dgreenheck/ez-tree'
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh'
import type { Compiled, PlacedNode } from '../sdk/compiler.js'
import { hash, deg, rng } from '../sdk/geometry.js'
import {visibleVariant} from '../sdk/visible-variant.js'
import type { Sky, XYZ } from '../sdk/model.js'
import { V } from './kit.js'

export type Media = Map<string,Blob>
export type Part = {geometry:T.BufferGeometry,material:T.MeshStandardMaterial}
export type Prototype = { key:string, parts:Part[], width:number, depth:number }
export type ModelUse = {node:PlacedNode,model:Prototype,matrix:T.Matrix4,color:T.Color}
type PresetName = keyof typeof TreePreset
const trees:Record<string,[PresetName,number,number,number]>={
  pine:['Pine Medium',0x668065,0x6e815f,.74],cedar:['Pine Large',0x526f60,0x556a55,.69],
  oak:['Oak Medium',0x819844,0xb77534,1],maple:['Oak Medium',0xa0452b,0xdc511d,1.08],
  birch:['Aspen Medium',0x99aa51,0xfbbd36,.93],poplar:['Aspen Large',0x859a45,0xeab840,.66],
  willow:['Ash Medium',0x8fa052,0xb7aa49,1.1],blossom:['Ash Medium',0xf6c9cd,0xbd6554,1],
}
export const variantOf=(n:PlacedNode)=>visibleVariant(n)

// The source atlases are already coloured. Multiplying a green or amber
// photograph by a second seasonal pigment loses entire colour channels.
// Bake a neutral detail map once for both the viewport and glTF export.
const leafMaps=new WeakMap<T.Texture,Promise<T.Texture>>()
function leafDetail(source:T.Texture){
  if(!leafMaps.has(source))leafMaps.set(source,(async()=>{
    // ez-tree starts loading the embedded atlases at module initialisation.
    // A project can be opened before TextureLoader finishes decoding them.
    const end=performance.now()+5000
    while(!source.image&&performance.now()<end)await new Promise(resolve=>setTimeout(resolve,10))
    const image=source.image as HTMLImageElement|null
    if(!image)throw Error('无法解析树叶贴图。')
    await image.decode()
    const canvas=document.createElement('canvas')
    canvas.width=image.width;canvas.height=image.height
    const ctx=canvas.getContext('2d')!
    ctx.drawImage(image,0,0)
    const pixels=ctx.getImageData(0,0,image.width,image.height),p=pixels.data
    // Average in sRGB to retain perceptual detail. Transparent texels must
    // not bias the reference midtone or alter the authored cutout coverage.
    let sum=0,total=0
    for(let i=0;i<p.length;i+=4){
      const value=.2126*p[i]+.7152*p[i+1]+.0722*p[i+2]
      sum+=p[i+3]*value;total+=p[i+3]
    }
    const mean=sum/Math.max(1,total)
    for(let i=0;i<p.length;i+=4){
      const value=.2126*p[i]+.7152*p[i+1]+.0722*p[i+2]
      p[i]=p[i+1]=p[i+2]=Math.max(140,223+(value-mean)*.73)
    }
    ctx.putImageData(pixels,0,0)
    const texture=new T.CanvasTexture(canvas)
    texture.colorSpace=T.SRGBColorSpace
    return texture
  })())
  return leafMaps.get(source)!
}

function leafShader(mat:T.MeshStandardMaterial,clock:T.IUniform<number>,wind:number,height:number,evergreen:boolean) {
  // MeshStandardMaterial.copy resets the defines on the white block pass.
  // Its original leaf response and all vertex positions remain unchanged.
  mat.defines={...mat.defines,LEAF_PIGMENT:1}
  mat.onBeforeCompile=shader=>{
    shader.uniforms.clock=clock
    shader.uniforms.wind={value:wind}
    shader.uniforms.treeHeight={value:height}
    shader.uniforms.translucency={value:evergreen?.25:.58}
    // Object-space bending uses an instance's world origin. Camera movement
    // must not change the phase or orientation of foliage.
    shader.vertexShader='uniform float clock,wind,treeHeight; varying vec2 leafTone;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      vec3 transformed=position;
      vec3 inst=vec3(0.);
      #ifdef USE_INSTANCING
         inst=instanceMatrix[3].xyz;
      #endif
      #ifdef LEAF_PIGMENT
         leafTone=vec2(smoothstep(.26,1.,position.y/treeHeight),sin(dot(inst.xz,vec2(.71,.27))));
      #endif
      float phase=dot(inst.xz,vec2(.52,.37))+clock*1.55+position.y*.6;
      transformed.x+=wind*.011*max(0.,position.y)*(.62*sin(phase)+.38*sin(phase*1.85+position.x*2.));
    `)
    // RE_Direct receives the attenuated, shadow-tested incident light. Use
    // its reverse cosine for a thin sheet and a soft forward scattering lobe.
    // This term vanishes in the shade. No extra shadow-map tap is needed.
    shader.fragmentShader='uniform float translucency; varying vec2 leafTone;\n'+shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>',`
        #include <lights_physical_pars_fragment>
        #ifdef LEAF_PIGMENT
          void shadeLeaf(IncidentLight source,vec3 p,vec3 n,vec3 v,vec3 nc,PhysicalMaterial m,inout ReflectedLight light){
            RE_Direct_Physical(source,p,n,v,nc,m,light);
            float through=max(0.,-dot(source.direction,n));
            float forward=max(0.,-dot(source.direction,v));
            float scatter=translucency*through*(.75+1.25*forward*forward);
            light.directDiffuse+=source.color*BRDF_Lambert(m.diffuseContribution)*scatter*vec3(1.12,1.,.82);
          }
          #undef RE_Direct
          #define RE_Direct shadeLeaf
        #endif
      `)
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        #ifdef LEAF_PIGMENT
          vec3 layer=mix(vec3(.74,.82,.9),vec3(1.18,1.06,.91),leafTone.x);
          diffuseColor.rgb*=layer*(1.+leafTone.y*vec3(.095,.048,-.04));
        #endif
      `)
      .replace('#include <opaque_fragment>',`
      #ifndef LEAF_PIGMENT
        outgoingLight += diffuseColor.rgb*.115;
      #endif
      #include <opaque_fragment>
    `)
  }
}

/** With no authored root, centre a static asset above its support plane.
 * A rooted mesh keeps its own horizontal origin even with asymmetric foliage. */
function flatten(key:string,meshes:T.Mesh[],height:number,stretch=1,support?:number|T.Vector3):Prototype {
  const box=new T.Box3(), parts:Part[]=[]
  for(const m of meshes) {
    if(Array.isArray(m.material))throw Error('请将多材质网格导出为 glTF 的独立图元。')
    const g=m.geometry.clone().applyMatrix4(m.matrixWorld)
    if(!g.getAttribute('normal'))g.computeVertexNormals()
    g.computeBoundingBox()
    box.union(g.boundingBox!)
    const src=m.material as T.MeshBasicMaterial|T.MeshStandardMaterial
    const mat=src instanceof T.MeshStandardMaterial?src:new T.MeshStandardMaterial({map:src.map,color:src.color,side:src.side})
    parts.push({geometry:g,material:mat})
  }
  if(box.isEmpty()||!Number.isFinite(box.max.y)||box.max.y-box.min.y<1e-6)throw Error('模型没有可用的立体网格。')
  const root=typeof support==='object'?support:box.getCenter(V()).setY(support??box.min.y)
  if(!Number.isFinite(root.y)||root.y>=box.max.y)throw Error('模型支撑面必须在模型顶部以下。')
  const k=height/(box.max.y-root.y), dims=box.getSize(V())
  for(const {geometry:g,material:m} of parts){
    g.translate(-root.x,-root.y,-root.z).scale(k*stretch,k,k*stretch)
    g.userData.shared=true
    if(g.attributes.position.count>900) computeBoundsTree.call(g,{maxLeafSize:14})
    if(m.map)m.map.anisotropy=4
  }
  return {parts,key,width:dims.x*k*stretch,depth:dims.z*k*stretch}
}

async function grow(key:string,species:string,height:number,variant:number,sky:Sky,time:T.IUniform<number>) {
  const [preset,summer,fall,stretch]=trees[species]
  const params=structuredClone(TreePreset[preset])
  const random=rng(hash(species+variant))
  params.seed=1100+Math.floor(random()*47012)
  const evergreen=params.type==='evergreen'
  const b=params.branch
  b.sections[0]=10; b.segments[0]=7
  b.segments[1]=4;b.sections[1]=evergreen?4:5
  b.segments[2]=3;b.sections[2]=3;b.sections[3]=2;b.segments[3]=3
  if(evergreen){
    b.children[0]=species==='cedar'?54:49
    params.leaves.count=17
    params.leaves.size*=1.52
    // At trunk fraction t the generator scales each bough to length L*(1-t).
    // Solve H*t - drop*(1-t) >= clearance + leaf reach, in source units.
    const drop=b.length[1]*Math.max(0,-Math.cos(b.angle[1]*Math.PI/180))
    const clearance=b.length[0]*Math.min(.18,2/height)
    const reach=params.leaves.size*(1+params.leaves.sizeVariance)
    const start=(clearance+reach+drop)/(b.length[0]+drop)
    b.start[1]=Math.max(b.start[1],start,.29+random()*.17)
  }else{
    b.children[0]=5+variant;b.children[1]=4;b.children[2]=3
    params.leaves.count=11;params.leaves.size*=1.4
    if(species==='willow'){b.force.strength=-.06;b.angle[2]=81}
    if(sky.season==='winter'){params.leaves.count=2;params.leaves.size*=.61}
  }
  const tree=new Tree()
  tree.loadFromJson(params as unknown as Parameters<Tree['loadFromJson']>[0])
  const old=tree.leavesMesh.material as T.MeshPhongMaterial
  const tint=new T.Color(sky.season==='autumn'?fall:summer)
  if(sky.season==='winter')tint.lerp(new T.Color(evergreen?0x436268:0x926e4f),evergreen?.42:.85)
  const {h,s,l}=tint.getHSL({h:0,s:0,l:0},T.SRGBColorSpace),spring=sky.season==='spring'
  tint.setHSL(h+random()*.027-.013-(spring?.016:0),s+(spring?.205:.115),l+random()*.065+(spring?.048:-.016),T.SRGBColorSpace)
  const leaves=new T.MeshStandardMaterial({name:'leaf',map:await leafDetail(old.map!),color:tint,alphaTest:evergreen?.27:.38,side:T.DoubleSide,roughness:.84})
  leafShader(leaves,time,sky.wind,height,evergreen)
  leaves.userData.deciduous=!evergreen
  tree.leavesMesh.material=leaves
  const bark=tree.branchesMesh.material as T.MeshPhongMaterial
  tree.branchesMesh.material=new T.MeshStandardMaterial({name:'bark',color:0x9a876f,map:bark.map,
    normalMap:bark.normalMap,aoMap:bark.aoMap,roughness:.94,side:T.DoubleSide})
  tree.updateMatrixWorld(true)
  const root=tree.branchesMesh.localToWorld(V())
  const proto=flatten(key,[tree.branchesMesh,tree.leavesMesh],height,stretch,root)
  for(const m of [tree.branchesMesh,tree.leavesMesh])m.geometry.dispose()
  old.dispose();bark.dispose()
  return proto
}

export function validateGLB(data:ArrayBuffer) {
  const view=new DataView(data)
  if(data.byteLength<20||view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==data.byteLength)
    throw Error('需要完整的 GLB 2.0 文件。')
  const n=view.getUint32(12,true)
  const json=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,n)))
  for(const chunk of [...(json.buffers??[]),...(json.images??[])])
    if(chunk.uri&&!chunk.uri.startsWith('data:'))throw Error('请先将所有资源嵌入 GLB，不接受外链纹理。')
  if(json.skins?.length)throw Error('该文件包含蒙皮，请先导出用于场景搭建的静态模型。')
}

type Imported={meshes:T.Mesh[],nodes:Map<number,T.Mesh[]>}
async function decode(bytes:ArrayBuffer):Promise<Imported> {
  validateGLB(bytes)
  const {scene,parser}=await new GLTFLoader().parseAsync(bytes,'')
  const meshes:T.Mesh[]=[]
  const nodes=new Map<number,T.Mesh[]>()
  scene.updateMatrixWorld(true)
  scene.traverse(n=>{
    if(!(n instanceof T.Mesh))return
    meshes.push(n)
    // Multi-primitive glTF nodes become Groups. Associate each primitive
    // with its nearest source node, independent of traversal order and names.
    for(let owner:T.Object3D|null=n;owner;owner=owner.parent){
      const index=parser.associations.get(owner)?.nodes
      if(index===undefined)continue
      if(!nodes.has(index))nodes.set(index,[])
      nodes.get(index)!.push(n)
      break
    }
  })
  return {meshes,nodes}
}

export async function measureAsset(bytes:ArrayBuffer){
  const {meshes:parts}=await decode(bytes),box=new T.Box3()
  for(const m of parts)box.expandByObject(m,true)
  if(box.isEmpty())throw Error('没有可用的模型网格。')
  const dims=box.getSize(V())
  for(const m of parts){m.geometry.dispose();for(const material of [m.material].flat())material.dispose()}
  return {height:dims.y,radius:Math.max(dims.x,dims.z)/2}
}

/** CPU geometry and textures are shared even when the original and candidate
 * are on screen alternately. Different uploads with the same filename cannot alias. */
export class Models {
  private originals=new Map<string,Promise<Imported>>()
  private prototypes=new Map<string,Promise<Prototype>>()
  constructor(private clock:T.IUniform<number>){}
  get(site:Compiled,media:Media,id:string,variant:number|'source'=0) {
    const item=site.library.get(id)!
    const sky=site.world.sky, custom=site.world.assets.find(a=>a.id===id)
    const file=custom?.hash??id,tree=item.source==='procedural'
    const index=variant==='source'?0:variant%(item.variants?.length??3)
    const group=variant==='source'?undefined:item.variants?.[index]
    const key=tree?[id,index,sky.season,sky.wind].join('_'):JSON.stringify([file,item.height,item.supportY,group])
    const found=this.prototypes.get(key)
    if(found)return found
    const load=async()=>{
      if(item.wildflower){
        const parts=wildflower(item.wildflower,index,item.height,this.clock,sky.wind)
        const box=new T.Box3()
        for(const part of parts)box.union(part.geometry.boundingBox!)
        const size=box.getSize(V())
        return {key,parts,width:size.x,depth:size.z}
      }
      if(tree)return grow(key,id,item.height,index,sky,this.clock)
      if(!this.originals.has(file)){
        const request=async()=>{
          if(custom){
            const blob=media.get(custom.hash)
            if(!blob)throw Error('找不到项目模型 '+item.name)
            return decode(await blob.arrayBuffer())
          }
          const response=await fetch('./data/models/'+id+'.glb')
          if(!response.ok)throw Error('资产库缺少 '+item.name)
          return decode(await response.arrayBuffer())
        }
        this.originals.set(file,request())
      }
      const original=await this.originals.get(file)!
      const meshes=group?group.flatMap(i=>{
        const parts=original.nodes.get(i)
        if(!parts?.length)throw Error(item.name+' 的原始 glTF 节点 '+i+' 缺失，请核对资产版本。')
        return parts
      }):original.meshes
      if(item.category==='林下')for(const mesh of meshes){
        const m=mesh.material as T.MeshStandardMaterial
        m.side=T.DoubleSide
        if(m.transparent){m.transparent=false;m.alphaTest=.41}
      }
      return flatten(key,meshes,item.height,1,item.supportY)
    }
    const job=load().catch(e=>{this.prototypes.delete(key);this.originals.delete(file);throw e})
    this.prototypes.set(key,job)
    return job
  }
  async instances(site:Compiled,media:Media):Promise<ModelUse[]> {
    return Promise.all(site.objects.filter(n=>n.body.kind==='prop').map(async node=>{
      if(node.body.kind!=='prop')throw Error('物件类型不匹配。')
      const {asset,height}=node.body
      const item=site.library.get(asset)!
      const model=await this.get(site,media,asset,visibleVariant(node,item))
      const scale=V(...node.scale).multiplyScalar(height?height/item.height:1)
      const [x,y,z]=node.rotation.map(v=>v*deg)
      const quat=new T.Quaternion().setFromEuler(new T.Euler(x,y,z,'YXZ'))
      const color=new T.Color(node.tint)
      const matrix=new T.Matrix4().compose(V(...node.position),quat,scale)
      return {node,model,matrix,color}
    }))
  }
  async dispose(){
    const materials=new Set<T.Material>()
    for(const promise of this.prototypes.values())for(const p of (await promise).parts){
      p.geometry.dispose();materials.add(p.material)
    }
    for(const promise of this.originals.values())for(const m of (await promise).meshes){m.geometry.dispose();for(const material of [m.material].flat())materials.add(material)}
    for(const m of materials){
      for(const t of Object.values(m))if(t instanceof T.Texture)t.dispose()
      m.dispose()
    }
    this.originals.clear();this.prototypes.clear()
  }
}

export function instanceGroups(items:ModelUse[]){
  const batches=new Map<string,ModelUse[]>()
  for(const item of items){
    const key=item.model.key
    if(!batches.has(key))batches.set(key,[])
    batches.get(key)!.push(item)
  }
  const root=new T.Group()
  for(const [key,batch] of batches)for(const {geometry,material} of batch[0].model.parts){
    const mesh=new T.InstancedMesh(geometry,material,batch.length)
    mesh.name=key;mesh.userData.ids=batch.map(i=>i.node.id)
    batch.forEach((info,k)=>{mesh.setMatrixAt(k,info.matrix);mesh.setColorAt(k,info.color)})
    mesh.castShadow=mesh.receiveShadow=true
    mesh.computeBoundingSphere()
    root.add(mesh)
  }
  return root
}
