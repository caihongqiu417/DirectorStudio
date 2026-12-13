import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {compile,walk,type View,type World,type XYZ} from '../../sdk/index.js'
import {Models,instanceGroups,type Media} from '../../renderer/library.js'
import {withOpenings,type Entry} from './core.js'

const home:View={eye:[9,6,14],target:[0,1.37,0],aspect:16/9,fov:48}
export class WorkshopView {
  private renderer:T.WebGLRenderer
  // Thumbnail decoding yields between GLBs. Never resize or paint the scene canvas here.
  private catalogRenderer=new T.WebGLRenderer({antialias:true})
  private scene=new T.Scene()
  private camera=new T.PerspectiveCamera(48,16/9,.035,170)
  private models=new Models({value:0})
  private controls:OrbitControls
  private objects=new T.Group()
  private ground=new T.Mesh(new T.PlaneGeometry(190,190),new T.MeshStandardMaterial({roughness:.96}))
  private light=new T.DirectionalLight(0xffebce,2.45)
  private surface=''
  private site?:ReturnType<typeof compile>
  private route?:ReturnType<typeof compile>
  constructor(public canvas:HTMLCanvasElement){
    const r=this.renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true})
    r.shadowMap.enabled=true
    r.shadowMap.type=T.PCFShadowMap
    r.toneMapping=T.ACESFilmicToneMapping
    r.toneMappingExposure=1.23
    this.catalogRenderer.setSize(320,320,false)
    this.catalogRenderer.toneMapping=r.toneMapping
    this.catalogRenderer.toneMappingExposure=r.toneMappingExposure
    const main=this.scene
    main.background=new T.Color(0xc5dfeb)
    main.fog=new T.FogExp2(0xc5dfeb,.024)
    this.light.position.set(-9,10,4)
    this.light.castShadow=true
    Object.assign(this.light.shadow.camera,{left:-12,right:12,bottom:-12,top:12,near:.1,far:40})
    this.light.shadow.camera.updateProjectionMatrix()
    this.light.shadow.mapSize.set(2048,2048)
    this.light.shadow.normalBias=.016
    this.light.shadow.bias=-.00008
    this.ground.rotation.x=-Math.PI/2
    this.ground.position.y=-.002
    this.ground.receiveShadow=true
    main.add(this.light,new T.HemisphereLight(0xe6f3ff,0xffd4ac,1.31),this.ground)
    const controls=this.controls=new OrbitControls(this.camera,canvas)
    controls.maxPolarAngle=Math.PI*.5-.002
    controls.maxDistance=42
    controls.minDistance=.35
    controls.addEventListener('change',()=>this.paint())
    this.move(home)
    new ResizeObserver(()=>this.paint()).observe(canvas)
  }
  paint(){
    const {canvas,camera,renderer}=this
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(w*h===0)return
    if(canvas.width!==w||canvas.height!==h)renderer.setSize(w,h,false)
    camera.aspect=w/h
    camera.updateProjectionMatrix()
    renderer.render(this.scene,camera)
  }
  info(){
    const gl=this.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
    return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)
  }
  move(view=home){
    this.camera.position.set(...view.eye)
    this.controls.target.set(...view.target)
    this.camera.fov=view.fov
    this.controls.update()
    this.paint()
  }
  async show(world:World,media:Media,entries:Entry[]){
    if(world.terrain.form!=='plane'||world.nodes.some(n=>n.visible&&n.body.kind!=='prop'))
      throw Error('这个独立视窗只展示平地上的独立物件，请用主工作台打开含道路或建筑的工程。')
    const site=compile(world)
    const instances=await this.models.instances(site,media)
    if(this.surface!==world.terrain.ground){
      const tex=await new T.TextureLoader().loadAsync('/ground/'+world.terrain.ground+'.jpg')
      tex.colorSpace=T.SRGBColorSpace
      tex.wrapS=tex.wrapT=T.RepeatWrapping
      tex.repeat.set(48,48)
      tex.anisotropy=4
      this.ground.material.map?.dispose()
      this.ground.material.map=tex
      this.ground.material.needsUpdate=true
      this.surface=world.terrain.ground
    }
    this.site=site
    this.route=withOpenings(site,entries.map(e=>e.part))
    this.scene.remove(this.objects)
    this.objects.children.forEach(m=>{if(m instanceof T.InstancedMesh)m.dispose()})
    this.objects=instanceGroups(instances)
    this.scene.add(this.objects)
    this.paint()
  }
  pick(event:PointerEvent){
    const r=new T.Raycaster(),rect=this.canvas.getBoundingClientRect()
    r.setFromCamera(new T.Vector2((event.clientX-rect.x)/rect.width*2-1,1-(event.clientY-rect.y)/rect.height*2),this.camera)
    const hit=r.intersectObjects(this.objects.children)[0]
    if(hit?.instanceId!==undefined)return hit.object.userData.ids[hit.instanceId] as string
  }
  private support(at:XYZ){
    const ray=new T.Raycaster()
    let y=at[1]
    for(const dz of [0,-.03,.03]){
      ray.set(new T.Vector3(at[0],at[1]+.21,at[2]+dz),new T.Vector3(0,-1,0))
      const hit=ray.intersectObjects(this.objects.children)[0]
      if(hit)y=Math.max(y,hit.point.y)
    }
    return y
  }
  step(forward:number,right:number){
    if(!this.route)return
    const eye=this.camera.position,dir=this.camera.getWorldDirection(new T.Vector3())
    dir.setY(0).normalize()
    const ground=this.route.ground.height([eye.x,eye.z])
    const [x,y,z]=walk(this.route,[eye.x,ground,eye.z],forward*dir.x-right*dir.z,forward*dir.z+right*dir.x,.25,.21,{height:1.8})
    const level=this.support([x,y,z])+1.59
    this.move({eye:[x,level,z],target:[x+dir.x,level-.06,z+dir.z],fov:72,aspect:16/9})
  }
  /** Fixed straight run, SDK collision steps, then foot height on the actual deck triangles. */
  travel(start:XYZ,endZ:number,frames:number){
    const delta=(endZ-start[2])/frames
    let raw=start,at=start
    const samples:XYZ[]=[start]
    for(let i=0;i<frames;i++){
      raw=walk(this.site!,raw,0,delta,.25,.21,{height:1.8})
      at=walk(this.route!,at,0,delta,.25,.21,{height:1.8})
      samples.push([at[0],this.support(at),at[2]])
    }
    return {raw,at,samples}
  }
  async thumbnails(world:World,media:Media,entries:Entry[],rear:boolean){
    const scene=new T.Scene(),r=this.catalogRenderer,site=compile(world)
    const camera=new T.OrthographicCamera(-1,1,1,-1,.01,150)
    const key=new T.DirectionalLight(0xfff1d0,2.2)
    key.position.set(-4,7,rear?-6:6)
    scene.add(key,new T.HemisphereLight(0xe1efff,0xffdebd,1.76))
    scene.background=new T.Color(0xe5ebea)
    const result=new Map<string,string>()
    const ds=rear?-1:1
    for(const {asset,part} of entries){
      const proto=await this.models.get(site,media,asset.id)
      const group=new T.Group()
      for(const p of proto.parts)group.add(new T.Mesh(p.geometry,p.material))
      const target=new T.Vector3(0,asset.height/2,0)
      camera.position.copy(target).add(new T.Vector3(.52*ds,.48,ds).normalize().multiplyScalar(20))
      camera.lookAt(target)
      camera.updateMatrixWorld()
      const box=new T.Box3().setFromObject(group).applyMatrix4(camera.matrixWorldInverse)
      const side=Math.max(box.max.x-box.min.x,box.max.y-box.min.y)*.56
      Object.assign(camera,{left:-side,right:side,top:side,bottom:-side})
      camera.updateProjectionMatrix()
      scene.add(group)
      r.render(scene,camera)
      result.set(part.key,r.domElement.toDataURL('image/jpeg',.93))
      scene.remove(group)
    }
    return result
  }
}
