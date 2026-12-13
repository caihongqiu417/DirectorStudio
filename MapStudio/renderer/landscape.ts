import * as T from 'three'
import { disposeBoundsTree } from 'three-mesh-bvh'
import { clamp, ease, rng, lerp, localXZ, v3, worldXZ } from '../sdk/geometry.js'
import { terrainGrid } from '../sdk/terrain-grid.js'
import type { Compiled } from '../sdk/compiler.js'
import type { Surface, XZ, XYZ } from '../sdk/model.js'
import { polygon, water } from './routes.js'
import { Palette, V } from './kit.js'

function terrainAxis(span:number,outer:boolean){
  // Spend samples on the editable ground. Outside the tile, keep the horizon
  // continuous and grow the triangle spacing geometrically.
  const grid=terrainGrid(span)
  const axis=Array.from({length:grid.divisions+1},(_,i)=>grid.at(i))
  if(outer) {
    let step=grid.pitch
    while(axis.at(-1)!<span*2.6){
      const v=axis.at(-1)!+step
      axis.push(v);axis.unshift(-v);step*=1.072
    }
  }
  return axis
}

export interface SoilBlend { ids:Surface[], bank:Palette['bank'] }
/** A small array texture gives all paint strokes one sampler. The layer weights
 * on the ground mesh are also used by the portable terrain baker. */
function albedoLayers({ids,bank}:SoilBlend) {
  const side=768,raw=new Uint8Array(side*side*4*ids.length)
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=side
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!
  ctx.translate(0,side);ctx.scale(1,-1)
  ids.forEach((s,i)=>{
    const img=bank.get(s)?.base.image as HTMLImageElement|undefined
    if(img)ctx.drawImage(img,0,0,side,side)
    else{ctx.fillStyle=({glass:'#89a9b8',canvas:'#b87b4c',bronze:'#af7d4b'} as Record<string,string>)[s];ctx.fillRect(0,0,side,side)}
    raw.set(ctx.getImageData(0,0,side,side).data,i*side*side*4)
  })
  const tex=new T.DataArrayTexture(raw,side,side,ids.length)
  tex.format=T.RGBAFormat;tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter
  tex.generateMipmaps=true;tex.anisotropy=8;tex.colorSpace=T.SRGBColorSpace;tex.needsUpdate=true
  return tex
}
const blendSource=`
  uniform highp sampler2DArray soilMaps;
  uniform vec3 mainLayers;
  uniform vec3 grassDry,grassWet;
  uniform float grassLayer;
  varying vec4 vGround;
  varying float vGrowth;
  vec3 albedo(vec2 uv, float layer) {
    vec3 a=texture(soilMaps,vec3(uv,layer)).rgb;
    vec3 b=texture(soilMaps,vec3(mat2(.56,-.23,.23,.56)*uv,layer)).rgb;
    vec3 albedoRGB=mix(a,b,.25);
    if(abs(layer-grassLayer)<.25){
      // Treat the scan as dried grass fibre detail. Pigment varies by
      // season and local moisture. A painted stone patch keeps its own RGB.
      float fibre=dot(albedoRGB,vec3(.2126,.7152,.0722));
      vec3 pigment=mix(grassDry,grassWet,smoothstep(.1,.87,vGrowth));
      albedoRGB=mix(albedoRGB,pigment*clamp(fibre/.225,.15,2.5),.88);
    }
    return albedoRGB;
  }
  vec3 terrainRGB(vec2 q) {
    vec3 soil=albedo(q,mainLayers.x);
    float s=smoothstep(.02,.99,vGround.x+dot(soil,vec3(.37))-.15);
    vec3 result=mix(soil,albedo(q*.81,mainLayers.y),s);
    result=mix(result,albedo(q*1.08,mainLayers.z),vGround.y*(1.-s));
    return mix(result,albedo(q,vGround.z),vGround.w);
  }
`
function terrainGeometry(site:Compiled,outer:boolean,ids:Surface[]) {
  const {world,ground}=site,t=world.terrain
  const axis=terrainAxis(t.span,outer),size=axis.length
  const pos=new Float32Array(size*size*3),uv=new Float32Array(size*size*2),tint=new Float32Array(pos.length)
  const blend=new Float32Array(size*size*4)
  const growth=new Float32Array(size*size)
  const indices=[]
  const a=ids.indexOf(t.ground)
  const lake=t.water
  const verges=ground.decks.filter(d=>d.route.use==='road'&&!d.route.border)
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const x=axis[i],z=axis[j],p:XZ=[x,z],n=i+j*size
    const y=ground.height(p),material=ground.sample(p)
    pos.set([x,y,z],n*3);uv.set([x/2.65,-z/2.65],n*2)
    const broad=ground.noise(.049*x,.049*z), coarse=ground.noise(x*.19,z*.19), detail=ground.noise(x*.88,z*.88)
    const alongShore=lake!==null?1-ease(lake,lake+1.3,y):0
    // Repeated foot traffic wears the verge beyond the edge of a road.
    // Use the same nearest section as walking, not its rectangular bounds.
    let wear=0
    if(Math.abs(x)<t.span*.51&&Math.abs(z)<t.span*.51)for(const road of verges){
      const width=clamp(road.width*.21,.34,.96)
      const d=road.curve.nearest(p,true).distance-road.width/2
      if(Math.abs(d)>width*1.6||Math.abs(ground.streetHeight(road,p)-y)>.3)continue
      wear=Math.max(wear,ease(width*(1.04+.47*detail+.23*coarse),0,Math.max(0,d))*(1-material.amount))
    }
    const dry=clamp(.91+.14*broad+.13*coarse+.09*detail-.31*alongShore-.29*wear,.32,1.21)
    const upland=clamp(y/Math.max(t.relief,1))
    growth[n]=clamp(.48+broad*.41+coarse*.22+detail*.09+alongShore*.48-upland*.24)
    tint.set([dry,dry,dry],n*3)
    blend.set([0,clamp(.08+upland*.54+.22*coarse+.16*broad+.12*detail+wear*.61),material.paint?ids.indexOf(material.paint):a,material.amount],n*4)
    if(i&&j)indices.push(n-size-1,n-1,n,n-size-1,n,n-size)
  }
  const geo=new T.BufferGeometry()
  geo.setIndex(indices)
  geo.setAttribute('position',new T.BufferAttribute(pos,3))
  geo.setAttribute('uv',new T.BufferAttribute(uv,2))
  geo.setAttribute('color',new T.BufferAttribute(tint,3))
  geo.setAttribute('soil',new T.BufferAttribute(blend,4))
  geo.setAttribute('growth',new T.BufferAttribute(growth,1))
  geo.computeVertexNormals()
  const normal=geo.attributes.normal
  for(let i=0;i<normal.count;i++) {
    const slope=ease(.94,.62,normal.getY(i))
    blend[i*4]=slope
    const below=pos[i*3+1]
    const valley=1-.29*clamp(-below/(1+t.relief)*4)
    for(let j=0;j<3;j++)tint[i*3+j]*=valley
  }
  return geo
}

type GroundBuffer={key:string,geometry:T.BufferGeometry,users:number}
function release(buffer:GroundBuffer){
  if(--buffer.users!==0)return
  disposeBoundsTree.call(buffer.geometry)
  buffer.geometry.dispose()
}

/** One warm entry per viewport. A retained original and a pending preview
 * can both outlive eviction. Each owns its own ground material and one
 * reference to the geometry, even when displaying the drafting grid. */
export class TerrainCache {
  private current?:GroundBuffer
  private closed=false
  acquire(site:Compiled,outer:boolean,ids:Surface[],owner:T.Material){
    // A cancelled view can still finish loading its textures after shutdown.
    if(this.closed)return terrainGeometry(site,outer,ids)
    const {world}=site
    // Ground evaluates strokes in document order and resolves foundations
    // against paths, including invisible guides. Never key on object identity.
    const inputs=world.nodes.filter(n=>n.body.kind==='patch'||n.body.kind==='path'||n.body.kind==='building')
    const key=JSON.stringify([world.id,world.seed,world.terrain,outer,ids,inputs])
    if(this.current?.key!==key){
      const geometry=terrainGeometry(site,outer,ids)
      geometry.userData.shared=true
      const previous=this.current
      this.current={key,geometry,users:1}
      if(previous)release(previous)
    }
    const buffer=this.current
    buffer.users++
    const drop=()=>{
      owner.removeEventListener('dispose',drop)
      release(buffer)
    }
    owner.addEventListener('dispose',drop)
    return buffer.geometry
  }
  dispose(){
    this.closed=true
    const last=this.current
    this.current=undefined
    if(last)release(last)
  }
}

export function terrain(site:Compiled,pal:Palette,outer=true,cache?:TerrainCache) {
  const {world,ground}=site,t=world.terrain
  const ids=Array.from(new Set([t.ground,t.steep,t.high,...ground.masks.filter(m=>m.patch.mode==='paint').map(m=>m.patch.surface)]))
  const a=ids.indexOf(t.ground),b=ids.indexOf(t.steep),c=ids.indexOf(t.high)
  const maps=albedoLayers({ids,bank:pal.bank})
  const mat=pal.finish(t.ground).clone()
  mat.name='地貌';mat.vertexColors=true
  // A white UV carrier also supports physically plain surfaces (canvas/metal).
  if(!mat.map)mat.map=pal.bank.get(t.steep)?.base??pal.bank.get(t.high)?.base??null
  const [straw,blade]={
    spring:[0xaac64f,0x419248],summer:[0x9caa39,0x286a38],
    autumn:[0xddae40,0x788331],winter:[0xb9b6a0,0x798685]
  }[world.sky.season]
  const uniforms={soilMaps:{value:maps},mainLayers:{value:V(a,b,c)},grassLayer:{value:ids.indexOf('meadow')},
    grassDry:{value:new T.Color(straw)},grassWet:{value:new T.Color(blade)}}
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms)
    shader.vertexShader='attribute vec4 soil; attribute float growth; varying float vGrowth; varying vec4 vGround; varying vec2 baseUv;\n'+shader.vertexShader
      .replace('#include <uv_vertex>','#include <uv_vertex>\n vGround=soil; vGrowth=growth; baseUv=uv;')
    shader.fragmentShader=blendSource+'\nvarying vec2 baseUv;\n'+shader.fragmentShader
      .replace('#include <map_fragment>','diffuseColor.rgb*=terrainRGB(baseUv);')
  }
  mat.customProgramCacheKey=()=> 'zaojing-soil'
  mat.addEventListener('dispose',()=>maps.dispose())
  pal.all.set('ground-surface',mat)
  const geo=cache?cache.acquire(site,outer,ids,mat):terrainGeometry(site,outer,ids)
  const groundMesh=new T.Mesh(geo,mat)
  groundMesh.name='地形';groundMesh.receiveShadow=true
  groundMesh.userData.terrain=true
  return {mesh:groundMesh,uniforms,ids}
}

/** Harvest the same material layers into a single PBR albedo for other engines.
 * Render in X/Z rather than through the user's current perspective camera. */
export function bakeTerrain(renderer:T.WebGLRenderer,land:ReturnType<typeof terrain>,span:number,side=2048) {
  const ortho=new T.OrthographicCamera(-1,1,1,-1,.01,4)
  const target=new T.WebGLRenderTarget(side,side,{depthBuffer:false})
  const mat=new T.ShaderMaterial({
    uniforms:{...land.uniforms,span:{value:span}},vertexColors:true,side:T.DoubleSide,
    vertexShader:`attribute vec4 soil; attribute float growth; varying float vGrowth; varying vec4 vGround; varying vec2 q; varying vec3 vTint; uniform float span;
      void main(){ q=uv; vGrowth=growth; vGround=soil; vTint=color; gl_Position=vec4(position.xz*2./span,0.,1.); }`,
    fragmentShader:blendSource+`
      varying vec2 q; varying vec3 vTint;
      void main(){gl_FragColor=vec4(pow(max(vec3(0.),terrainRGB(q)*vTint),vec3(.454545)),1.);}`,
  })
  const src=new T.Mesh(land.mesh.geometry,mat);src.frustumCulled=false
  const prev=renderer.getRenderTarget()
  const buffer=new Uint8Array(side*side*4)
  try{
    renderer.setRenderTarget(target)
    renderer.render(src,ortho)
    renderer.readRenderTargetPixels(target,0,0,side,side,buffer)
  }finally{renderer.setRenderTarget(prev);target.dispose();mat.dispose()}
  const canvas=document.createElement('canvas');canvas.width=canvas.height=side
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(buffer.buffer),side,side),0,0)
  return canvas
}

export function flatWater(level:number,span:number){
  const geo=new T.PlaneGeometry(span*3.75,span*3.75).rotateX(-Math.PI/2).translate(0,level,0)
  return water(geo,level)
}

export { meadow } from './meadow.js'
