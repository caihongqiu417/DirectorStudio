import * as T from 'three'
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {buildView,Cache,type SceneView} from '../../renderer/set.js'
import {surfaceSampler,type SurfaceFrame} from '../../renderer/surfaces.js'
import {assemblyView,assemblyBytes} from '../../app/project-layers.js'
import type {Project} from '../../app/files.js'
import {compile} from '../../sdk/compiler.js'
import {Receivers,type Hit} from './receivers.js'
import {PaintView,type Pen} from './painting.js'
import {Journal,readLayers,type Brush} from './layers.js'

const cache=new Cache()
export class Work {
  readonly receivers:Receivers
  readonly paint:PaintView
  readonly history:Journal
  readonly sampler:ReturnType<typeof surfaceSampler>
  constructor(readonly project:Project,readonly view:SceneView,renderer:T.WebGLRenderer){
    // The sampler omits animated ground cover. Match it exactly in this
    // still editing view. The archived project retains cover and wind.
    view.root.traverse(o=>{
      if(o.userData.detail)o.visible=false
      if(o instanceof T.Mesh&&o.material instanceof T.MeshStandardMaterial){
        for(const t of [o.material.map,o.material.normalMap,o.material.roughnessMap])if(t)t.anisotropy=1
      }
    })
    view.land.uniforms.soilMaps.value.anisotropy=1
    view.scene.environment=null
    view.scene.backgroundBlurriness=0
    view.lighting.fill.intensity*=1.5
    view.lighting.sun.shadow.mapSize.setScalar(1024)
    this.receivers=new Receivers(view)
    this.paint=new PaintView(this.receivers)
    this.history=new Journal(readLayers(project.world.id,project.extensions),face=>this.receivers.writable(face))
    this.paint.show(this.history.head)
    this.sampler=surfaceSampler(renderer,view)
  }
  dispose(){this.sampler.dispose();this.paint.dispose();this.view.dispose()}
}
export async function createWork(project:Project,gl:T.WebGLRenderer){
  const {world,extensions,media}=project
  const site=assemblyView(world,assemblyBytes(extensions))??compile(world)
  const view=await buildView(site,cache,media)
  try{return new Work(project,view,gl)}
  catch(e){view.dispose();throw e}
}

const V=T.Vector3
type Handlers={brush:()=>Brush,allowed:()=>boolean,changed:(text:string)=>void}
export class Stage {
  gl:T.WebGLRenderer
  camera=new T.PerspectiveCamera(43,1,.04,1200)
  orbit:OrbitControls
  work?:Work
  private frame?:SurfaceFrame
  private pen?:Pen
  private last?:T.Vector2
  private pointer?:number
  private queued=false
  private base?:T.FramebufferTexture
  private background={value:null as T.FramebufferTexture|null}
  private copy=new FullScreenQuad(new T.ShaderMaterial({
    uniforms:{base:this.background},depthWrite:false,depthTest:false,
    vertexShader:'varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'uniform sampler2D base; varying vec2 st;void main(){gl_FragColor=texture2D(base,st);}'
  }))
  get active(){return !!this.pen}
  constructor(private el:HTMLCanvasElement,private ui:Handlers){
    this.gl=new T.WebGLRenderer({canvas:el,antialias:false,preserveDrawingBuffer:true})
    this.gl.toneMapping=T.ACESFilmicToneMapping
    this.gl.shadowMap.enabled=true;this.gl.shadowMap.type=T.PCFShadowMap
    this.gl.shadowMap.autoUpdate=false
    this.orbit=new OrbitControls(this.camera,el)
    this.orbit.mouseButtons={LEFT:null,MIDDLE:T.MOUSE.PAN,RIGHT:T.MOUSE.ROTATE}
    this.orbit.maxPolarAngle=Math.PI*.55
    this.orbit.minDistance=.28
    this.orbit.zoomToCursor=true
    this.orbit.addEventListener('change',()=>this.reset())
    new ResizeObserver(()=>{
      const w=el.clientWidth,h=el.clientHeight
      if(!w||!h)return
      this.cancel()
      this.gl.setSize(w,h,false)
      this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.reset()
    }).observe(el)
    el.addEventListener('pointerdown',e=>this.start(e),true)
    el.addEventListener('pointermove',e=>this.move(e))
    el.addEventListener('pointerup',e=>this.finish(e))
    el.addEventListener('lostpointercapture',e=>{if(e.pointerId===this.pointer)this.cancel()})
    el.addEventListener('pointercancel',()=>this.cancel())
    el.addEventListener('pointerleave',()=>this.guide())
    window.addEventListener('blur',()=>this.cancel())
  }
  private reset(){
    this.guide()
    this.frame=undefined
    this.base?.dispose();this.base=undefined
    this.camera.updateMatrixWorld()
    this.draw()
  }
  draw(){
    if(this.queued)return
    this.queued=true
    requestAnimationFrame(()=>{
      this.queued=false
      this.pen?.flush()
      if(this.work)this.render(this.work)
    })
  }
  /** Freeze the view's color and retain the original depth until the next
   * camera change. Only the ink is drawn during a stroke. Occlusion still
   * uses the actual depth buffer. Paint tiles never write depth. */
  private render(work:Work){
    const {scene,root}=work.view,gl=this.gl
    if(!this.base){
      work.paint.group.visible=false
      gl.render(scene,this.camera)
      work.paint.group.visible=true
      this.base=new T.FramebufferTexture(this.el.width,this.el.height)
      gl.copyFramebufferToTexture(this.base)
      this.background.value=this.base
    }else{
      gl.autoClear=false
      this.copy.render(gl)
      gl.autoClear=true
    }
    if(!work.paint.group.children.length)return
    const sky=scene.background
    try{
      gl.autoClear=false;scene.background=null;root.visible=false
      gl.render(scene,this.camera)
    }finally{gl.autoClear=true;root.visible=true;scene.background=sky}
  }
  show(work:Work){
    if(work!==this.work){
      this.work=work
      this.gl.toneMappingExposure=work.view.lighting.exposure
      this.gl.shadowMap.needsUpdate=true
      this.reset()
    }
    this.draw()
  }
  aim(id:string,direction:'front'|'back'|'top'|'all'){
    if(!this.work||this.active)return
    const view=this.work.view,span=view.site.world.terrain.span
    const box=direction==='all'?undefined:view.boxes.get(id)
    const target=box?.getCenter(new V())??new V(0,view.site.ground.height([0,0]),0)
    const size=box?.getSize(new V())
    const dist=size?Math.max(size.y,size.z/this.camera.aspect,size.x/this.camera.aspect)*1.75+size.length()*.4
      :direction==='all'?span*1.05:Math.min(12,span*.7)
    this.orbit.maxDistance=Math.max(2*span,dist*2)
    this.camera.far=Math.max(500,span*7,dist*3);this.camera.updateProjectionMatrix()
    const yaw=(view.site.byId.get(id)?.rotation[1]??0)*Math.PI/180
    const axis=direction==='top'?new V(0,1,.001):direction==='back'?new V(0,.13,-1)
      :direction==='all'?new V(.35,1,.8):new V(0,.13,1)
    axis.applyAxisAngle(new V(0,1,0),yaw)
    this.orbit.target.copy(target)
    this.camera.position.copy(target).addScaledVector(axis.normalize(),dist)
    this.orbit.update()
    this.reset()
  }
  private uv(e:PointerEvent){
    const r=this.el.getBoundingClientRect()
    return new T.Vector2((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height)
  }
  private guide(hit?:Hit){
    const path=(radius:number)=>{
      if(!hit||!radius)return ''
      const axis=Math.abs(hit.normal.y)>.99?new V(0,0,1):new V(0,1,0)
      const u=axis.cross(hit.normal).normalize(),v=hit.normal.clone().cross(u)
      const points=[]
      for(let k=0;k<48;k++){
        const t=k*Math.PI/24
        const p=hit.point.clone().addScaledVector(u,radius*Math.sin(t)).addScaledVector(v,radius*Math.cos(t)).project(this.camera)
        points.push([(1+p.x)*this.el.clientWidth/2,(1-p.y)*this.el.clientHeight/2].join(','))
      }
      return 'M'+points.join('L')+'Z'
    }
    const b=this.ui.brush(),ring=path(b.width/2)
    for(const id of ['halo','circle'])document.getElementById(id)!.setAttribute('d',ring)
    document.getElementById('inner')!.setAttribute('d',path(b.width*b.hardness/2))
    const node=hit?.part.owner?this.work?.view.site.byId.get(hit.part.owner):undefined
    document.getElementById('where')!.textContent=hit?(node?.name??'地面')+(node?.locked?' · 已锁定':' · '+Math.round(b.width*100)+' 厘米'):'在可见表面落笔'
  }
  private sample(p:T.Vector2){
    if(!this.work)return
    this.frame??=this.work.sampler.capture(this.camera,this.el.width,this.el.height,cache.clock.value)
    return this.work.receivers.hit(this.camera,p.x,p.y,this.frame)
  }
  private start(e:PointerEvent){
    if(e.button!==0||!this.work||this.pen)return
    e.stopImmediatePropagation()
    const p=this.uv(e)
    try{
      const hit=this.sample(p)
      if(!hit)throw Error('请在地面、墙面或屋面落笔。道具和水面只参与遮挡。')
      if(e.altKey){this.orbit.target.copy(hit.point);this.orbit.update();return}
      if(!this.ui.allowed())return
      this.pen=this.work.paint.begin(hit,this.frame!,this.ui.brush())
      this.pointer=e.pointerId
      this.orbit.enabled=false
      this.el.setPointerCapture(e.pointerId)
      this.last=p
      this.pen.move(hit);this.guide(hit);this.draw()
    }catch(e){this.cancel();this.ui.changed(String(e))}
  }
  private move(e:PointerEvent){
    if(!this.work)return
    const p=this.uv(e)
    if(!this.pen){
      if(!e.buttons&&this.ui.allowed())this.guide(this.sample(p))
      return
    }
    if(e.pointerId!==this.pointer)return
    try{
      const a=this.last!,n=Math.max(1,Math.ceil(Math.max(Math.abs(p.x-a.x)*this.el.width,Math.abs(p.y-a.y)*this.el.height)/3))
      // Collinear rays on one plane sweep one capsule. Keep transitions
      // between receivers even when a sparse event spans a narrow post.
      let tail:Hit|undefined
      for(let i=1;i<=n;i++){
        const hit=this.sample(a.clone().lerp(p,i/n))
        const valid=hit&&this.pen.chart.point(hit)?hit:undefined
        if(!valid){
          if(tail)this.pen.move(tail)
          this.pen.move()
          tail=undefined
        }else if(!tail||i===n||this.pen.chart.face.owner===null&&i%8===0){
          this.pen.move(valid)
          tail=valid
        }else tail=valid
        if(i===n)this.guide(valid)
      }
      this.last=p;this.draw()
    }catch(e){this.cancel();this.ui.changed(String(e))}
  }
  private finish(e:PointerEvent){
    if(!this.pen||e.pointerId!==this.pointer)return
    this.move(e)
    if(!this.pen)return
    try{
      this.work!.history.propose(this.pen.end())
      this.release()
      this.ui.changed('可以接着画，也可以转到背面检查。确认后才会写入工程。')
    }catch(e){this.cancel();this.ui.changed(String(e))}
  }
  private release(){
    const id=this.pointer
    this.pen=undefined;this.pointer=undefined;this.last=undefined
    this.orbit.enabled=true
    if(id!==undefined&&this.el.hasPointerCapture(id))this.el.releasePointerCapture(id)
    this.guide();this.draw()
  }
  cancel(){
    if(!this.pen)return
    this.release()
    this.work!.paint.show(this.work!.history.current)
  }
}
