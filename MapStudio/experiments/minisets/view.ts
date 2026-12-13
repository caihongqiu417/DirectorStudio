import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {clearShot,focusShot} from '../../renderer/focus.js'
import {buildView,Cache,type SceneView} from '../../renderer/set.js'
import type {Media} from '../../renderer/library.js'
import {type Compiled,type World,type XZ} from '../../sdk/index.js'

/** On-demand rendering keeps the software renderer idle between edits. */
export class Tabletop {
  private cache=new Cache()
  private gl:T.WebGLRenderer
  private camera=new T.PerspectiveCamera(39,1,.025,450)
  private orbit:OrbitControls
  private scene?:SceneView
  private marks=new T.Group()
  private saved=new Map<World,SceneView>()
  private revision=0
  private queued=false
  private last?:[number,number]
  pick:(id:string|undefined,point:XZ,multi:boolean)=>void=()=>{}
  constructor(readonly el:HTMLCanvasElement){
    this.gl=new T.WebGLRenderer({canvas:el,antialias:true,preserveDrawingBuffer:true})
    this.gl.shadowMap.enabled=true
    this.gl.shadowMap.type=T.PCFShadowMap
    this.gl.shadowMap.autoUpdate=false
    this.gl.toneMapping=T.ACESFilmicToneMapping
    this.gl.toneMappingExposure=1.03
    this.orbit=new OrbitControls(this.camera,el)
    this.orbit.maxPolarAngle=Math.PI*.48
    this.orbit.minDistance=.5
    this.orbit.maxDistance=150
    this.orbit.target.set(0,.45,0)
    this.camera.position.set(2.55,3.35,5.1)
    this.orbit.update()
    this.orbit.addEventListener('change',()=>this.queue())
    const resize=()=>{
      const {clientWidth:w,clientHeight:h}=el
      if(!w||!h)return
      this.gl.setSize(w,h,false)
      this.camera.aspect=w/h
      this.camera.updateProjectionMatrix()
      this.queue()
    }
    new ResizeObserver(resize).observe(el)
    resize()
    el.addEventListener('pointerdown',e=>{this.last=e.button===0?[e.clientX,e.clientY]:undefined})
    el.addEventListener('pointerup',e=>{
      if(!this.last||Math.hypot(e.clientX-this.last[0],e.clientY-this.last[1])>4||!this.scene)return
      this.last=undefined
      const b=el.getBoundingClientRect(),ray=new T.Raycaster()
      ray.setFromCamera(new T.Vector2((e.clientX-b.left)*2/b.width-1,1-(e.clientY-b.top)*2/b.height),this.camera)
      for(const hit of ray.intersectObject(this.scene.root,true)){
        let obj:T.Object3D|null=hit.object
        let id:string|undefined
        while(obj&&!id){
          id=obj.userData.id??obj.userData.ids?.[hit.instanceId??0]
          obj=obj.parent
        }
        if(id||hit.object===this.scene.land.mesh){
          this.pick(id,[hit.point.x,hit.point.z],e.shiftKey);return
        }
      }
    })
  }
  private queue(){
    if(this.queued)return
    this.queued=true
    requestAnimationFrame(()=>{this.queued=false;this.draw()})
  }
  private draw(){
    if(this.scene)this.gl.render(this.scene.scene,this.camera)
  }
  async show(site:Compiled,media:Media,ids:string[],focus=false){
    const version=++this.revision
    const old=this.saved.get(site.world)
    const view=old??await buildView(site,this.cache,media)
    if(version!==this.revision){if(!old)view.dispose();return}
    this.saved.delete(site.world)
    this.saved.set(site.world,view)
    if(this.saved.size>2){
      const first=this.saved.keys().next().value!
      this.saved.get(first)!.dispose()
      this.saved.delete(first)
    }
    if(view!==this.scene){
      this.scene=view
      // Neutral inspection light. Avoid regenerating an HDR environment for every preview.
      const {sun,fill}=view.lighting
      view.scene.environment=null
      view.scene.background=new T.Color(0xe9eee5)
      view.scene.fog=new T.FogExp2(0xd3dfd5,.025)
      sun.color.set(0xffead0)
      sun.intensity=3.45
      fill.intensity=2.05
      fill.color.set(0xe3efff);fill.groundColor.set(0xe5c299)
      sun.shadow.mapSize.set(1024,1024)
      Object.assign(sun.shadow.camera,{left:-7,right:7,top:7,bottom:-7,near:.1,far:60})
      sun.shadow.camera.updateProjectionMatrix()
      sun.shadow.normalBias=.006
      this.relight()
    }
    if(focus){
      if(ids.length)this.center(ids)
      else {
        const shot=site.world.cameras.at(-1)?.view
        if(shot){
          this.camera.position.fromArray(shot.eye)
          this.orbit.target.fromArray(shot.target)
          this.orbit.update();this.relight()
        }else this.home()
      }
    }
    this.mark(ids)
    this.draw()
  }
  private relight(){
    if(!this.scene)return
    const {sun}=this.scene.lighting
    sun.target.position.copy(this.orbit.target)
    sun.position.copy(this.orbit.target).add(new T.Vector3(-6,10,5))
    this.gl.shadowMap.needsUpdate=true
  }
  private mark(ids:string[]){
    for(const o of this.marks.children as T.LineSegments[]){
      o.geometry.dispose();(o.material as T.Material).dispose()
    }
    this.marks.clear()
    this.scene!.scene.add(this.marks)
    for(const id of ids){
      const b=this.scene!.boxes.get(id)
      if(!b)continue
      const box=new T.Box3Helper(b.clone().expandByScalar(.018),new T.Color(0xffdf89))
      const mat=box.material as T.LineBasicMaterial
      mat.transparent=true;mat.opacity=.88;mat.toneMapped=false
      this.marks.add(box)
    }
  }
  center(ids:string[]){
    const b=new T.Box3()
    for(const id of ids){
      const box=this.scene?.boxes.get(id)
      if(box)b.union(box)
    }
    if(b.isEmpty())return
    const p=b.getCenter(new T.Vector3()),size=b.getSize(new T.Vector3())
    // Keep floor contact above the review strip. Test the original and
    // candidate from the same eye, including nearby wall and roof meshes.
    const reach=Math.max(1.2,size.length()*1.92)
    const target=p.clone()
    target.y-=size.y*.08
    const direction=this.camera.position.clone().sub(this.orbit.target).normalize()
    // A saved eye-level walkthrough can hide all tabletop detail. Start at
    // least 18 degrees above the horizon, then let focusShot resolve walls.
    direction.y=Math.max(direction.y,Math.hypot(direction.x,direction.z)*Math.tan(Math.PI/10))
    direction.normalize()
    const desired=direction.clone().multiplyScalar(reach).add(target)
    const scenes=[...this.saved.values()].filter(v=>v.site.world.id===this.scene!.site.world.id)
    const view={target:target.toArray(),eye:desired.toArray(),aspect:this.camera.aspect,fov:this.camera.fov}
    // The shared scene query deliberately excludes the selection. Check
    // sightlines to siblings on each support before testing the room.
    const items=ids.flatMap(id=>{
      const n=this.scene!.site.byId.get(id),box=this.scene!.boxes.get(id)
      return n&&box?[{id,rest:n.rest,box,point:box.getCenter(new T.Vector3())}]:[]
    })
    const ray=new T.Ray(),hit=new T.Vector3()
    const preferred=items.length>16?view:clearShot(view,eye=>{
      let blocked=0
      for(const a of items){
        ray.origin.copy(eye)
        ray.direction.copy(a.point).sub(eye).normalize()
        if(items.some(b=>a.id!==b.id&&a.rest===b.rest&&ray.intersectBox(b.box,hit)&&
          eye.distanceToSquared(hit)<eye.distanceToSquared(a.point)))blocked++
      }
      return blocked
    })
    const shot=focusShot(preferred,ids,scenes)
    this.camera.position.fromArray(shot.eye)
    this.orbit.target.copy(target)
    this.orbit.update()
    this.relight();this.queue()
  }
  flip(){
    const d=this.camera.position.clone().sub(this.orbit.target)
    this.camera.position.copy(this.orbit.target).add(d.multiply(new T.Vector3(-1,1,-1)))
    this.orbit.update()
  }
  bookmark(){
    const at=this.orbit.target.clone(),eye=this.camera.position.clone()
    return ()=>{
      this.orbit.target.copy(at);this.camera.position.copy(eye)
      this.orbit.update();this.relight();this.queue()
    }
  }
  home(){
    const h=this.scene?.site.ground.height([0,0])??0
    this.orbit.target.set(0,h+.45,0)
    this.camera.position.set(2.55,h+3.35,5.1)
    this.orbit.update()
    this.relight()
    this.queue()
  }
  snapshot(){
    this.marks.visible=false;this.draw()
    const c=document.createElement('canvas')
    c.width=360;c.height=Math.round(360*this.el.height/this.el.width)
    c.getContext('2d')!.drawImage(this.el,0,0,c.width,c.height)
    this.marks.visible=true;this.draw()
    return c.toDataURL('image/jpeg',.9)
  }
  /** Render a genuine catalogue model without inserting it into the scene. */
  async tile(site:Compiled,media:Media,id:string){
    const model=await this.cache.models.get(site,media,id)
    const scene=new T.Scene(),box=new T.Box3()
    for(const part of model.parts){
      const o=new T.Mesh(part.geometry,part.material)
      scene.add(o);box.expandByObject(o)
    }
    const center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3())
    const d=Math.max(size.y,Math.hypot(size.x,size.z)*.85)*.72
    const cam=new T.OrthographicCamera(-d*1.35,d*1.35,d,-d,.001,d*10)
    cam.position.copy(center).addScaledVector(new T.Vector3(.95,.85,1.6),d*2)
    cam.lookAt(center)
    const sun=new T.DirectionalLight(0xffe9cb,3)
    sun.position.set(-3,4,3)
    scene.add(sun,new T.HemisphereLight(0xeaf3ff,0xf6dcc4,2))
    const w=162,h=120,rt=new T.WebGLRenderTarget(w,h,{colorSpace:T.SRGBColorSpace})
    const bytes=new Uint8Array(w*h*4)
    try{
      this.gl.setRenderTarget(rt);this.gl.setClearColor(0,0)
      this.gl.render(scene,cam)
      this.gl.readRenderTargetPixels(rt,0,0,w,h,bytes)
    }finally{this.gl.setRenderTarget(null);rt.dispose()}
    const c=document.createElement('canvas')
    c.width=w;c.height=h
    const ctx=c.getContext('2d')!,img=ctx.createImageData(w,h)
    for(let y=0;y<h;y++)img.data.set(bytes.subarray(y*w*4,(y+1)*w*4),(h-1-y)*w*4)
    ctx.putImageData(img,0,0)
    return c.toDataURL('image/webp',.88)
  }
}
