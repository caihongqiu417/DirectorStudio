import * as T from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh'
import { deg, worldXZ } from '../sdk/geometry.js'
import type { Compiled, PlacedNode } from '../sdk/compiler.js'
import {compileLandform} from '../sdk/landform/bridge.js'
import {bridgeMesh} from './bridge-mesh.js'
import { Palette, TextureBank, disposeGeometry, V } from './kit.js'
import { building } from './architecture.js'
import { lightFacades,placeEmitter,type Aperture,type Emitter } from './facade-light.js'
import { litter } from './litter.js'
import { flatWater, meadow, terrain, TerrainCache } from './landscape.js'
import { polygon, primitive, ribbon, water } from './routes.js'
import { lightScene, Skies, type Lighting } from './light.js'
import { bindFlowerPicking, flowerDepth } from './wildflowers.js'
import { Models, instanceGroups, type Media, type ModelUse } from './library.js'

export type Pass='block'|'surface'|'beauty'
export class Cache {
  clock={value:0}
  skies=new Skies()
  maps=new TextureBank()
  models=new Models(this.clock)
  terrain=new TerrainCache()
  dispose(){this.terrain.dispose();this.skies.dispose();this.maps.dispose();void this.models.dispose()}
}
export type Representation={node:PlacedNode,root:T.Object3D}
export type SceneView={
  site:Compiled, blank:boolean, scene:T.Scene,root:T.Group, models:ModelUse[], lighting:Lighting,
  parts:Representation[], land:ReturnType<typeof terrain>, water:T.Mesh[],
  boxes:Map<string,T.Box3>, setPass:(value:Pass)=>void,dispose:()=>void,
}

/** Major ticks every five metres; derivatives provide screen-space line
 * width and retire individual ticks close to the horizon, at any zoom. */
function draftingGrid(span:number) {
  return new T.ShaderMaterial({
    uniforms:{span:{value:span}},toneMapped:false,
    vertexShader:`
      varying vec2 xz;
      void main(){
        xz=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 xz;
      uniform float span;
      float grid(vec2 p,float width) {
        vec2 stepSize=max(fwidth(p),vec2(.00001));
        vec2 d=abs(fract(p-.5)-.5)/stepSize;
        vec2 line=(1.-smoothstep(vec2(0.),vec2(width),d))*(1.-smoothstep(vec2(.16),vec2(.74),stepSize));
        return max(line.x,line.y);
      }
      void main(){
        float band=1.-smoothstep(.19,.5,max(abs(xz.x),abs(xz.y))/span);
        float vignette=1.-smoothstep(0.,span*.46,length(xz));
        vec3 c=vec3(.016,.022,.029)+vec3(.009,.015,.022)*vignette;
        c+=band*(.014*grid(xz,1.)+.026*grid(xz/5.,1.15));
        vec2 axes=1.-smoothstep(vec2(0.),vec2(1.2),abs(xz)/max(fwidth(xz),vec2(1e-4)));
        c+=band*(axes.x*vec3(.01,.094,.087)+axes.y*vec3(.108,.054,.028));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  })
}
function applyTransform(obj:T.Object3D,n:PlacedNode){
  obj.position.fromArray(n.position)
  obj.rotation.set(n.rotation[0]*deg,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ')
  obj.scale.fromArray(n.scale)
}
function setTint(obj:T.Object3D,n:PlacedNode,pal:Palette){
  if(n.tint==='#ffffff')return
  obj.traverse(m=>{
    if(m instanceof T.Mesh&&m.material instanceof T.MeshStandardMaterial) {
      const key=m.material.uuid+n.tint
      if(!pal.all.has(key)){
        const variant=m.material.clone()
        variant.color.multiply(new T.Color(n.tint))
        pal.all.set(key,variant)
      }
      m.material=pal.all.get(key)!
    }
  })
}
function lamp(n:PlacedNode) {
  const b=n.body
  if(b.kind!=='light')throw Error('需要灯光')
  const light=b.type==='point'?new T.PointLight(b.color,b.power,b.distance)
    :new T.SpotLight(b.color,b.power,b.distance,b.cone*deg*.5,.47)
  const assembly=new T.Group()
  assembly.add(light)
  if(light instanceof T.SpotLight){
    light.target.position.set(0,-1,0)
    assembly.add(light.target)
  }
  const bulb=new T.Mesh(new T.SphereGeometry(.087,12,8),new T.MeshBasicMaterial({color:b.color}))
  bulb.name='光源';bulb.userData.local=true
  assembly.add(bulb)
  return assembly
}

export async function buildView(site:Compiled,cache:Cache,media:Media,blank=false):Promise<SceneView>{
  // Preserve the incoming compiled site (including assembly contact faces).
  // Use the same bridge solids for the scene, picking, walking and exchange.
  site=compileLandform(site)
  const doc=site.world,scene=new T.Scene()
  const pal=new Palette(doc,cache.maps)
  try{
    const [lighting,models]=await Promise.all([
      lightScene(scene,doc,cache.skies),cache.models.instances(site,media),pal.prepare()
    ])
    return assemble(site,cache,blank,scene,pal,lighting,models)
  }catch(error){
    // Drop the ground reference even if a later mesh could not be built.
    pal.dispose()
    throw error
  }
}

function assemble(site:Compiled,cache:Cache,blank:boolean,scene:T.Scene,pal:Palette,lighting:Lighting,models:ModelUse[]):SceneView{
  const doc=site.world,root=new T.Group()
  root.name=doc.title
  const land=terrain(site,pal,!blank,cache.terrain)
  const waterMeshes:Reflector[]=[],parts:Representation[]=[]
  const boxes=new Map<string,T.Box3>()
  const props=instanceGroups(models)
  const ground=land.mesh
  const emitters:Emitter[]=[]
  const apertures:Aperture[]=[]
  const extra=new T.Group()
  scene.add(root,extra)
  root.add(ground,props)
  for(const use of models) {
    const ob=new T.Box3()
    for(const p of use.model.parts) {
      if(!p.geometry.boundingBox)p.geometry.computeBoundingBox()
      ob.union(p.geometry.boundingBox!.clone().applyMatrix4(use.matrix))
    }
    boxes.set(use.node.id,ob)
    if(use.node.sample!==undefined){
      if(!boxes.has(use.node.sourceId))boxes.set(use.node.sourceId,new T.Box3())
      boxes.get(use.node.sourceId)!.union(ob)
    }
  }
  if(blank) {
    const plane:T.Mesh=land.mesh
    plane.material=draftingGrid(doc.terrain.span)
    plane.userData.local=true
    scene.fog=null
    scene.background=new T.Color(.016,.022,.029)
  }else{
    if(doc.terrain.water!==null) {
      const lake=flatWater(doc.terrain.water,doc.terrain.span)
      waterMeshes.push(lake);root.add(lake)
    }
    if(doc.terrain.cover){
      const grass=meadow(site,cache.clock,land.mesh.geometry)
      grass.userData.local=true
      root.add(grass)
    }
  }
  for(const n of site.objects) {
    const b=n.body
    let obj:T.Object3D
    switch(b.kind) {
      case 'building':obj=building(b,pal,n.name,n.id,lighting.day<1?source=>apertures.push(source):undefined);break
      case 'shape':obj=primitive(b,pal);break
      case 'light':obj=lamp(n);break
      case 'path':{
        const road=site.ground.roads.get(n.id)!
        obj=b.use==='bridge'?bridgeMesh(site.ground,road,pal):ribbon(site.ground,road,pal)
        break
      }
      case 'patch':{
        const area=b.area.map(p=>worldXZ(n,p))
        const y=b.amount+n.position[1]
        const bbox=new T.Box3()
        for(const [x,z] of area)bbox.expandByPoint(V(x,site.ground.height([x,z]),z))
        boxes.set(n.id,bbox)
        if(b.mode!=='water')continue
        obj=water(polygon(area,y),y)
        break
      }
      default:continue
    }
    if(obj instanceof Reflector)waterMeshes.push(obj)
    if(b.kind!=='path'&&b.kind!=='patch')applyTransform(obj,n)
    setTint(obj,n,pal)
    obj.name=n.name;obj.userData.id=n.id
    obj.updateMatrixWorld(true)
    if(apertures.length){
      for(const source of apertures)emitters.push(placeEmitter(source,obj.matrixWorld,1-lighting.day))
      apertures.length=0
    }
    boxes.set(n.id,new T.Box3().setFromObject(obj))
    parts.push({node:n,root:obj})
    root.add(obj)
  }
  for(const w of waterMeshes) {
    const u=(w.material as T.ShaderMaterial).uniforms
    u.sunDir.value.copy(lighting.dir);u.haze.value.copy(lighting.air)
    u.uTime=cache.clock;u.uWeather.value=doc.sky.wind
  }
  const originals=new Map<T.Mesh,T.Material|T.Material[]>()
  const white=new T.MeshStandardMaterial({color:0xc4c8c4,side:T.DoubleSide,roughness:.95})
  const terrainClay=white.clone();terrainClay.color.setHex(0x747d7c)
  const roadClay=white.clone();roadClay.color.setHex(0xe3c38f)
  const waterClay=white.clone();waterClay.color.setHex(0x539595)
  const flowerShadow=flowerDepth(cache.clock,doc.sky.wind)
  const masked=new Map<T.Material,T.MeshStandardMaterial>()
  const maps=new Map<T.Object3D,T.Material>()
  const surfaces=scene.background,fog=scene.fog,lightColor=lighting.sun.color.clone()
  const brightness=lighting.sun.intensity,skyBrightness=scene.environmentIntensity
  const skyFill=lighting.fill.color.clone(),groundFill=lighting.fill.groundColor.clone(),power=lighting.fill.intensity
  const support:T.Mesh[]=[ground]
  for(const {node:n,root:obj} of parts)if(n.body.kind==='path')obj.traverse(m=>maps.set(m,roadClay))
  for(const {node:n,root:obj} of parts)if(n.body.kind==='path'&&n.body.use==='road')
    obj.traverse(o=>{if(o instanceof T.Mesh)support.push(o)})
  root.updateMatrixWorld(true)
  root.traverse(m=>{
    if(!(m instanceof T.Mesh))return
    originals.set(m,m.material)
    if(m.material.name==='wildflower'){
      m.customDepthMaterial=flowerShadow
      if(m instanceof T.InstancedMesh)bindFlowerPicking(m,cache.clock,doc.sky.wind)
    }
    if((m.material.name==='wildflower'||m.material.map&&m.material.alphaTest>0)&&!masked.has(m.material)){
      // Keep the leaf silhouette and its animation in all camera passes.
      const clay=m.material.clone() as T.MeshStandardMaterial
      clay.color.copy(white.color)
      const apply=m.material.onBeforeCompile.bind(m.material)
      clay.onBeforeCompile=(shader,renderer)=>{
        apply(shader,renderer)
        shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',
          '#include <alphatest_fragment>\n diffuseColor.rgb=diffuse;')
      }
      masked.set(m.material,clay)
    }
    if(!m.userData.detail&&!m.geometry.boundsTree&&m.geometry.attributes.position.count>500)
      computeBoundsTree.call(m.geometry,{maxLeafSize:16})
    if(!(m instanceof T.InstancedMesh))m.raycast=acceleratedRaycast
  })
  const ambient=new T.HemisphereLight(0xfff7e7,0xb4c5ca,1.25)
  scene.add(ambient)
  if(!blank){
    const leaves=litter(site,models,support)
    if(leaves){root.add(leaves);originals.set(leaves,leaves.material)}
  }
  const bounce=lightFacades(pal,emitters)
  const setPass=(value:Pass)=>{
    if(blank)return
    const beauty=value==='beauty',clay=value==='block'
    if(bounce)bounce.enabled.value=beauty
    for(const water of waterMeshes){
      // During blockout the reflector will receive a shared clay material.
      const original=originals.get(water) as T.ShaderMaterial
      original.uniforms.daylight.value=beauty?lighting.day:1
    }
    for(const [m,src] of originals) {
      if(m.userData.detail)m.visible=beauty
      const w=m instanceof Reflector
      m.material=clay?(w?waterClay:m===ground?terrainClay:maps.get(m)??masked.get(src as T.Material)??white):src
      // Reflector reads its shader uniforms during draw, including while swapping views.
      if(w)m.userData.muted=clay
    }
    scene.background=beauty?surfaces:new T.Color(clay?0x758387:0x9cabae)
    scene.fog=beauty?fog:null
    ambient.visible=!beauty
    lighting.sun.intensity=beauty?brightness:2.1
    // Layout and material checks have neutral illumination, independent
    // of the art direction. Never relight the measured depth or ID pass.
    if(beauty){
      lighting.fill.color.copy(skyFill)
      lighting.fill.groundColor.copy(groundFill)
      lighting.fill.intensity=power
    }else{
      lighting.fill.color.setHex(0xb4c6ee).lerp(new T.Color(0xdde7ff),lighting.day)
      lighting.fill.groundColor.setHex(0x948173)
      lighting.fill.intensity=.16+lighting.day*.23+doc.sky.cloud*.52
    }
    lighting.sun.color.copy(beauty?lightColor:new T.Color(0xfff6e5))
    scene.environmentIntensity=beauty?skyBrightness:.61
    for(const item of parts)if(item.node.body.kind==='light')item.root.visible=beauty
  }
  setPass('beauty')
  let disposed=false
  const dispose=()=>{
    if(disposed)return
    disposed=true
    bounce?.dispose()
    setPass('beauty')
    disposeGeometry(scene)
    scene.traverse(m=>{
      if(m instanceof T.Mesh&&m.userData.local)m.material.dispose()
      if(m instanceof T.GridHelper){m.geometry.dispose();m.material.dispose()}
      if(m instanceof T.Light)m.dispose()
    })
    for(const w of waterMeshes)w.dispose()
    for(const mat of [white,terrainClay,roadClay,waterClay,flowerShadow,...masked.values()])mat.dispose()
    pal.dispose()
  }
  return {site,blank,scene,root,models,lighting,parts,land,water:waterMeshes,boxes,setPass,dispose}
}
