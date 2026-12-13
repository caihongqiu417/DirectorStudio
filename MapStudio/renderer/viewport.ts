import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { compile, walk } from '../sdk/compiler.js'
import { bounds, clamp, deg, dist, horizontal, simplify, v3, worldXZ } from '../sdk/geometry.js'
import { outline, type Stroke } from '../sdk/selection.js'
import type { World, XZ, XYZ, View } from '../sdk/model.js'
import type { Media } from './library.js'
import {focusShot} from './focus.js'
import {reviewShot} from './review-shot.js'
import {detailView,localSubjects,needsInspection,previewBounds,type ClearFrame} from './inspection.js'
import { Film } from './light.js'
import { V } from './kit.js'
import { surfaceSampler, visibleStroke } from './surfaces.js'
import { settle, type Contact, type PlacementSize } from '../sdk/support.js'
import { buildView, Cache, type Pass, type SceneView } from './set.js'
import { BuildGuide, type BuildGuideData } from './build-guide.js'

export type Tool='select'|'move'|'line'|'loop'|'brush'|'place'
export type Lens='orbit'|'map'|'walk'
export type Hit=Contact
function normalAt(hit:T.Intersection,ray:T.Ray):XYZ|undefined{
  if(!hit.face)return
  const matrix=hit.object.matrixWorld.clone()
  if(hit.object instanceof T.InstancedMesh&&hit.instanceId!==undefined){
    const instance=new T.Matrix4()
    hit.object.getMatrixAt(hit.instanceId,instance)
    matrix.multiply(instance)
  }
  const normal=hit.face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(matrix))
  if(normal.dot(ray.direction)>0)normal.negate()
  return normal.toArray()
}
export type Interaction={
  hit:(hit:Hit|null,multi:boolean)=>void
  mark:(s:Stroke)=>void
  move:(id:string,delta:XZ)=>void
  place:(hit:Hit)=>void
  guide?:(hit:Hit)=>BuildGuideData|undefined
  status:(msg:string)=>void
  lens:(lens:Lens)=>void
}
export const perspective=(span:number,aspect:number):View=>{
  const s=clamp(span/110,.4,5)
  return {eye:[s*12,s*10,s*24],target:[0,s*2,0],fov:47,aspect}
}
export function makeCamera(view:View, aspect=view.aspect) {
  let cam:T.PerspectiveCamera|T.OrthographicCamera
  if(view.ortho){
    const r=view.ortho*.5
    cam=new T.OrthographicCamera(-r*aspect,r*aspect,r,-r,.08,6000)
    cam.up.set(0,0,-1)
  }else cam=new T.PerspectiveCamera(view.fov,aspect,.07,3000)
  cam.position.fromArray(view.eye)
  cam.lookAt(V(...view.target))
  cam.updateMatrixWorld()
  return cam
}
function ignoreKey(e:KeyboardEvent) {
  const tag=(e.target as Element)?.tagName
  return ['TEXTAREA','INPUT','SELECT','BUTTON'].includes(tag)||e.altKey||e.ctrlKey||e.metaKey
}

export class Viewport {
  readonly gl:T.WebGLRenderer
  readonly cache=new Cache()
  readonly film=new Film()
  readonly overlay=new T.Scene()
  private readonly placement=new BuildGuide()
  private pointer?:Pick<PointerEvent,'clientX'|'clientY'>
  private placementDirty=false
  private lastPlacement=-Infinity
  private readonly cast=new T.Raycaster()
  private readonly events=new AbortController()
  private readonly resize:ResizeObserver
  private readonly fit:()=>void
  private readonly layoutSize=new T.Vector2()
  private readonly bufferSize=new T.Vector2()
  private readonly held=new Set<string>()
  private scene?:SceneView
  private sampler?:ReturnType<typeof surfaceSampler>
  private releaseSurfaces(){
    this.sampler?.dispose()
    this.sampler=undefined
  }
  private loaded=new Map<World,SceneView>()
  private generation=0
  private control!:OrbitControls
  private camera!:T.PerspectiveCamera|T.OrthographicCamera
  private player?:T.PerspectiveCamera
  get playing(){return !!this.player}
  private orbit?:View
  private points:XZ[]=[]
  private trace:XZ[]=[]
  surfacePen=false
  private down?:{x:number,y:number,hit:Hit|null,button:number}
  private feet:XYZ=[0,0,0]
  private horizontalAngle=0
  private verticalAngle=0
  private interval=0
  private modified=true
  private time=0
  private last=0
  private pointerT=0
  private ready=false
  private started=performance.now()
  private overlayItems:T.Object3D[]=[]
  private dimension=1
  private transform?:{id:string,at:XZ,delta:XZ}
  private selection:string[]=[]
  private stroke?:Stroke
  private route:XYZ[]=[]
  lens:Lens='orbit'
  pass:Pass='beauty'
  private activeTool:Tool='select'
  get tool(){return this.activeTool}
  set tool(value:Tool){
    this.activeTool=value
    this.hidePlacement()
    if(value==='place')this.updatePlacement()
  }
  radius=2
  fps=0
  paused=false
  /** Optional read-only tap after scene shading, before selection outlines. */
  onPicture?:(source:HTMLCanvasElement)=>void
  // A bookmark or a focus jump can cut between distant views in one draw.
  // Continuous orbit and walking leave this serial unchanged.
  cameraCut=0
  constructor(readonly canvas:HTMLCanvasElement,readonly handlers:Interaction) {
    this.overlay.add(this.placement.group)
    this.gl=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance',preserveDrawingBuffer:true})
    this.gl.shadowMap.enabled=true
    this.gl.shadowMap.type=T.PCFShadowMap
    this.gl.toneMapping=T.ACESFilmicToneMapping
    this.gl.outputColorSpace=T.SRGBColorSpace
    this.gl.setPixelRatio(Math.min(devicePixelRatio,1.65))
    this.cast.firstHitOnly=true
    this.fit=()=>{
      const w=canvas.clientWidth,h=canvas.clientHeight
      if(!w||!h||w===this.layoutSize.x&&h===this.layoutSize.y)return
      this.layoutSize.set(w,h)
      this.dimension=w/h
      if(this.camera instanceof T.PerspectiveCamera)this.camera.aspect=w/h
      else if(this.camera){this.camera.left=-this.camera.top*w/h;this.camera.right=-this.camera.left}
      this.camera?.updateProjectionMatrix();this.modified=true
      this.updatePlacement()
    }
    this.resize=new ResizeObserver(this.fit);this.resize.observe(canvas)
    this.fit()
    this.setCamera(perspective(100,this.dimension))
    const opts={signal:this.events.signal}
    const capture={capture:true,...opts}
    canvas.addEventListener('pointerenter',this.trackPlacement,capture)
    canvas.addEventListener('pointerleave',this.leavePlacement,capture)
    canvas.addEventListener('pointerdown',this.start,capture)
    canvas.addEventListener('pointermove',this.drag,capture)
    canvas.addEventListener('pointerup',this.end,capture)
    canvas.addEventListener('pointercancel',this.cancel,capture)
    canvas.addEventListener('contextmenu',e=>e.preventDefault(),opts)
    window.addEventListener('keydown',e=>{
      if(this.player||ignoreKey(e))return
      if(e.code==='Escape'&&this.lens==='walk'){this.setLens('orbit');return}
      this.held.add(e.code)
    },opts)
    window.addEventListener('keyup',e=>this.held.delete(e.code),opts)
    window.addEventListener('blur',()=>{this.held.clear();this.leavePlacement()},opts)
    this.gl.setAnimationLoop(this.animate)
  }
  get active(){return this.scene}
  get isReady(){return this.ready}
  async show(world:World,media:Media,blank=false,retain?:World,compiled?:SceneView['site']) {
    const job=++this.generation
    this.ready=false
    this.hidePlacement()
    if(this.scene?.site.world.id!==world.id)this.placement.update(1)
    let view=this.loaded.get(world)
    if(!view) {
      if(compiled&&compiled.world!==world)throw Error('预览与工程版本不一致。')
      view=await buildView(compiled??compile(world),this.cache,media,blank)
      if(job!==this.generation){view.dispose();return false}
      this.loaded.set(world,view)
    }
    this.loaded.delete(world);this.loaded.set(world,view)
    if(this.loaded.size>2) {
      // A -> draft B -> draft C must keep A for comparison. Retire the
      // superseded draft instead of evicting the only confirmed scene.
      const first=[...this.loaded].find(([doc])=>doc!==world&&doc!==retain)!
      this.loaded.delete(first[0]);first[1].dispose()
    }
    if(this.scene!==view)this.releaseSurfaces()
    this.scene=view
    this.setPass(this.pass)
    this.decorate()
    this.ready=true
    this.draw()
    return true
  }
  setPass(pass:Pass){
    if(pass!==this.pass)this.releaseSurfaces()
    this.pass=pass
    const s=this.scene
    if(!s)return
    s.setPass(pass)
    const fog=pass==='beauty'&&this.lens!=='map'
    if(!fog)s.scene.fog=null
    this.modified=true
  }
  private setCamera(view:View) {
    this.control?.dispose()
    this.camera=makeCamera(view,this.dimension)
    this.control=new OrbitControls(this.camera,this.canvas)
    this.control.target.fromArray(view.target)
    this.control.maxPolarAngle=Math.PI*.49
    this.control.minDistance=.14;this.control.maxDistance=2200
    this.control.enableDamping=true;this.control.dampingFactor=.14
    this.control.mouseButtons={LEFT:null,MIDDLE:T.MOUSE.PAN,RIGHT:this.lens==='map'?T.MOUSE.PAN:T.MOUSE.ROTATE}
    this.control.enableRotate=this.lens!=='map'
    this.control.enabled=this.lens!=='walk'
    this.control.zoomToCursor=this.lens==='map'
    this.control.update()
    this.control.addEventListener('change',()=>{
      this.modified=true
      if(this.tool==='place')this.placementDirty=true
    })
    this.updatePlacement()
    this.modified=true
  }
  view():View {
    const cam=this.camera
    const target=this.lens==='walk'?cam.getWorldDirection(V()).multiplyScalar(6).add(cam.position):this.control.target
    return {eye:cam.position.toArray(),target:target.toArray(),aspect:this.dimension,
      fov:cam instanceof T.PerspectiveCamera?cam.fov:47,
      ...(cam instanceof T.OrthographicCamera?{ortho:cam.top*2/cam.zoom}:{})}
  }
  look(view:View){
    this.cameraCut++
    this.lens=view.ortho?'map':'orbit'
    this.handlers.lens(this.lens)
    this.setCamera(view)
    this.setPass(this.pass)
  }
  setLens(lens:Lens) {
    if(this.lens===lens)return
    const span=this.scene?.site.world.terrain.span??100
    const from=this.view()
    if(this.lens==='orbit')this.orbit=from
    this.lens=lens
    if(lens==='map'){
      const height=Math.max(span,120)
      this.setCamera({eye:[0,height,0],target:[0,0,0],aspect:this.dimension,ortho:span*1.06/Math.min(1,this.dimension),fov:47})
    }else if(lens==='walk'){
      const g=this.scene!.site.ground
      const origin=from.ortho?from.target:from.eye
      const x=clamp(origin[0],-span*.47,span*.47),z=clamp(origin[2],-span*.47,span*.47)
      this.feet=[x,g.floor([x,z]),z]
      this.horizontalAngle=from.ortho?0:Math.atan2(x-from.target[0],z-from.target[2])
      this.verticalAngle=-.03
      this.setCamera({...perspective(span,this.dimension),fov:64})
      this.updateWalk(0)
    }else this.setCamera(this.orbit??perspective(span,this.dimension))
    this.held.clear();this.handlers.lens(lens)
    this.setPass(this.pass)
  }
  frameChanges(before:World,after:World,ids:string[],clear?:ClearFrame,automatic=false){
    const a=this.loaded.get(before),b=this.loaded.get(after)
    if(!a||!b||this.lens==='walk')return false
    const local=localSubjects(a,b,ids)
    if(automatic&&(this.lens!=='orbit'||!local.length||!clear||
      !needsInspection(previewBounds([a,b],local),this.view(),clear)))return false
    if(local.length&&clear){
      const close=detailView([a,b],local,this.view(),clear)
      if(close){this.look(close);return true}
    }
    if(automatic)return false
    const shot=reviewShot(a,b,ids,this.dimension)
    if(!shot)return false
    this.look(ids.some(id=>b.site.byId.get(id)?.body.kind==='prop'||a.site.byId.get(id)?.body.kind==='prop')?focusShot(shot,ids,[a,b]):shot)
    return true
  }
  frame(id?:string){
    const s=this.scene
    if(!s)return
    const box=id?s.boxes.get(id):undefined
    if(!box||box.isEmpty()) {
      this.look(perspective(s.site.world.terrain.span,this.dimension))
      return
    }
    const close=id&&detailView([s],[id],this.view(),{width:this.dimension,height:1,top:0,bottom:1})
    if(close){this.look(close);return}
    const radius=clamp(box.getSize(V()).length()*.97,1.6,350),center=box.getCenter(V())
    const pos=center.clone().addScaledVector(V(.48,.36,.82).normalize(),radius*1.32)
    this.look(focusShot({eye:pos.toArray(),target:center.toArray(),aspect:this.dimension,fov:47},[id!],[s]))
  }
  private updateWalk(dt:number) {
    const f=Number(this.held.has('KeyW'))-Number(this.held.has('KeyS'))
    const l=Number(this.held.has('KeyD'))-Number(this.held.has('KeyA'))
    const speed=(this.held.has('ShiftLeft')?7:2.7)*dt/(Math.hypot(f,l)||1)
    const a=this.horizontalAngle,c=Math.cos(a),s=Math.sin(a)
    if(this.scene)this.feet=walk(this.scene.site,this.feet,(l*c-f*s)*speed,(-f*c-l*s)*speed)
    this.camera.position.fromArray(this.feet);this.camera.position.y+=1.67
    this.camera.rotation.set(this.verticalAngle,a,0,'YXZ')
    this.camera.updateMatrixWorld()
    this.modified=true
  }
  private uv(e:Pick<PointerEvent,'clientX'|'clientY'>):XZ {
    const r=this.canvas.getBoundingClientRect()
    return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]
  }
  /** Recheck the same screen pixel next frame, e.g. after changing snap
   * settings. Never reuse a world hit across a projection or camera change. */
  updatePlacement(){
    this.lastPlacement=-Infinity
    this.placementDirty=this.tool==='place'&&!!this.pointer
  }
  landed(data:BuildGuideData){
    this.placement.show(data)
    this.placement.pulse()
    this.hidePlacement()
    this.modified=true
  }
  private hidePlacement(){
    this.placementDirty=false
    if(this.placement.group.visible){
      this.placement.hide()
      this.modified=true
    }
  }
  private leavePlacement=()=>{
    this.pointer=undefined
    this.hidePlacement()
  }
  private trackPlacement=(e:PointerEvent)=>{
    if(this.player||!this.handlers.guide||e.pointerType==='touch')return
    this.pointer={clientX:e.clientX,clientY:e.clientY}
    if(this.tool==='place')this.placementDirty=true
  }
  private refreshPlacement(ms:number){
    if(!this.placementDirty||this.down)return
    if(!this.ready||this.paused||this.lens==='walk'||this.tool!=='place'||!this.pointer||!this.handlers.guide)
      return this.hidePlacement()
    // Coalesce mouse, orbit damping and zoom events. A pick can require
    // reading the visible surface on alpha-tested foliage.
    if(ms-this.lastPlacement<1000/24)return
    this.placementDirty=false
    this.lastPlacement=ms
    const uv=this.uv(this.pointer)
    if(!uv.every(v=>v>=0&&v<=1))return this.leavePlacement()
    const hit=this.pick(uv)
    const guide=hit&&this.handlers.guide(hit)
    if(!guide)return this.hidePlacement()
    this.placement.show(guide)
    this.modified=true
  }
  measure(view?:View,reuse=true) {
    if(!this.scene)throw Error('请先加载场景。')
    const cam=view?makeCamera(view):this.camera
    const aspect=view?.aspect??this.dimension
    const size=this.gl.getDrawingBufferSize(new T.Vector2())
    const height=Math.min(size.y,size.x/aspect)
    if(!reuse)this.releaseSurfaces()
    this.sampler??=surfaceSampler(this.gl,this.scene)
    try{return this.sampler.capture(cam,Math.max(1,Math.round(height*aspect)),Math.max(1,Math.round(height)),this.time)}
    finally{if(!reuse)this.releaseSurfaces()}
  }
  traceObjects(uv:XZ[],tool:'brush'|'loop',view?:View){
    return visibleStroke(this.measure(view),uv,tool)
  }
  /** Object IDs and frontmost triangle depth resolve reference drawings too.
   * There is no projection onto a guessed flat plane under a bridge. */
  pick(uv:XZ,terrainOnly=false,view?:View):Hit|null {
    const s=this.scene
    if(!s)return null
    const cam=view?makeCamera(view):this.camera
    cam.updateMatrixWorld(true)
    this.cast.setFromCamera(new T.Vector2(uv[0]*2-1,1-uv[1]*2),cam)
    const list=this.cast.intersectObject(terrainOnly?s.land.mesh:s.root,true)
    for(const hit of list){
      let obj:T.Object3D|null=hit.object, id:string|undefined
      if(obj.userData.detail)continue
      if(hit.instanceId!=null)id=obj.userData.ids?.[hit.instanceId]
      let hidden=false
      while(obj){
        if(!obj.visible){hidden=true;break}
        if(!id&&obj.userData.id)id=obj.userData.id
        obj=obj.parent
      }
      if(hidden)continue
      const material=(hit.object as T.Mesh).material
      const surface=Array.isArray(material)?material[hit.face?.materialIndex??0]:material
      if(!terrainOnly&&surface?.alphaTest>0&&'map' in surface&&surface.map){
        const size=this.gl.getDrawingBufferSize(new T.Vector2())
        const aspect=view?.aspect??this.dimension,height=Math.min(size.y,size.x/aspect)
        this.sampler??=surfaceSampler(this.gl,s)
        return this.sampler.contact(cam,uv,Math.max(1,Math.round(height*aspect)),Math.max(1,Math.round(height)),this.time)
      }
      return {id,point:hit.point.toArray(),normal:normalAt(hit,this.cast.ray)}
    }
    return null
  }
  support(hit:Hit,size:PlacementSize){
    return settle(this.scene!.site,hit,size,this.surfaceBelow(hit))
  }
  surfaceBelow(hit:Hit){
    const s=this.scene!
    const ray=new T.Raycaster()
    ray.firstHitOnly=true
    const candidates=s.parts.filter(part=>part.node.body.kind!=='light'&&part.root.visible)
    // Draw batches may contain an entire forest. Test only the chosen
    // prop's transformed triangles when placing something on furniture.
    const model=hit.id?s.models.find(item=>item.node.id===hit.id):undefined
    const base=model?.model.parts.map(part=>{
      const m=new T.Mesh(part.geometry,part.material)
      m.matrixWorld.copy(model.matrix)
      return m
    })??[]
    return ([x,z]:XZ,ceiling:number)=>{
      const meshes:T.Object3D[]=[s.land.mesh,...base]
      for(const {node,root} of candidates){
        const box=s.boxes.get(node.id)!
        if(x>=box.min.x&&x<=box.max.x&&z>=box.min.z&&z<=box.max.z)meshes.push(root)
      }
      ray.set(V(x,ceiling,z),V(0,-1,0))
      const first=ray.intersectObjects(meshes,true)[0]
      if(!first)return
      return {point:first.point.toArray(),normal:normalAt(first,ray.ray),id:base.some(m=>m===first.object)?model?.node.id:undefined}
    }
  }
  private start=(e:PointerEvent)=>{
    if(this.player)return
    this.canvas.focus({preventScroll:true})
    if(this.lens!=='walk'&&e.button!==0)return
    if(!this.ready)return
    this.canvas.setPointerCapture(e.pointerId)
    e.stopImmediatePropagation()
    const draw=['line','loop','brush'].includes(this.tool)
    if(this.lens!=='walk'&&this.surfacePen&&['loop','brush'].includes(this.tool)){
      this.down={x:e.clientX,y:e.clientY,button:e.button,hit:null}
      this.trace=[this.uv(e)]
      this.control.enabled=false
      this.decorate()
      return
    }
    const hit=this.lens==='walk'?null:this.pick(this.uv(e),draw)
    this.down={x:e.clientX,y:e.clientY,button:e.button,hit}
    if(hit&&draw){
      this.points=[horizontal(hit.point)];this.decorate()
    }else if(hit?.id&&this.tool==='move'){
      const origin=this.pick(this.uv(e),true)
      if(origin)this.transform={id:hit.id,at:horizontal(origin.point),delta:[0,0]}
    }
  }
  private drag=(e:PointerEvent)=>{
    this.trackPlacement(e)
    if(!this.down)return
    if(this.lens==='walk'){
      this.horizontalAngle-=e.movementX*.0037
      this.verticalAngle=clamp(this.verticalAngle-e.movementY*.0037,-1.45,1.45)
      return
    }
    if(this.trace.length){
      this.trace.push(this.uv(e));this.decorate();return
    }
    if(!this.points.length&&!this.transform)return
    if(e.timeStamp-this.pointerT<9)return
    this.pointerT=e.timeStamp
    const hit=this.pick(this.uv(e),true)
    if(!hit)return
    const p=horizontal(hit.point)
    if(this.transform){
      const a=this.transform.at
      this.transform.delta=[p[0]-a[0],p[1]-a[1]]
    }else if(dist(this.points.at(-1)!,p)>.07)this.points.push(p)
    this.decorate()
  }
  private end=(e:PointerEvent)=>{
    const down=this.down
    if(!down||down.button!==e.button)return
    this.down=undefined
    if(this.canvas.hasPointerCapture(e.pointerId))this.canvas.releasePointerCapture(e.pointerId)
    if(this.lens==='walk')return
    if(this.trace.length){
      this.control.enabled=true
      const trace=this.trace
      this.trace=[]
      try{
        if(this.tool==='loop'||this.tool==='brush')
          this.handlers.mark(this.traceObjects([...trace,this.uv(e)],this.tool))
      }catch(err){this.handlers.status((err as Error).message)}
    }else if(this.transform){
      const {id,delta}=this.transform
      if(Math.hypot(...delta)>.04)this.handlers.move(id,delta)
      else this.handlers.hit(down.hit,e.shiftKey)
      this.transform=undefined
    }else if(this.points.length){
      const last=this.pick(this.uv(e),true)
      if(last)this.points.push(horizontal(last.point))
      const points=simplify(this.points,.09)
      this.points=[]
      if(this.tool==='brush' || points.length>=(this.tool==='loop'?3:2))this.handlers.mark({points,tool:this.tool as Stroke['tool'],radius:this.radius})
      else this.handlers.status('请拖动画笔，给出完整路径或选区。')
    }else if(this.tool==='place'&&down.hit)this.handlers.place(down.hit)
    else this.handlers.hit(down.hit,e.shiftKey)
    this.decorate()
  }
  private cancel=()=>{
    if(this.player)return
    this.leavePlacement()
    this.down=undefined;this.transform=undefined;this.points=[];this.trace=[]
    this.control.enabled=this.lens!=='walk'
    this.decorate()
  }
  showSelection(ids:string[],stroke?:Stroke) {
    this.selection=ids;this.stroke=stroke;this.decorate()
  }
  showRoute(points:XYZ[]){
    this.route=points
    this.decorate()
  }
  private clearDecor(){
    for(const o of this.overlayItems){
      this.overlay.remove(o)
      if(o instanceof T.Line||o instanceof T.Mesh||o instanceof T.Points){o.geometry.dispose();o.material.dispose()}
    }
    this.overlayItems=[]
  }
  private decorate(){
    this.clearDecor()
    const s=this.scene
    this.modified=true
    if(!s)return
    const add=(line:T.Object3D)=>{this.overlayItems.push(line);this.overlay.add(line)}
    if(this.route.length>1){
      const line=new T.Line(new T.BufferGeometry().setFromPoints(this.route.map(([x,y,z])=>V(x,y+.06,z))),
        new T.LineBasicMaterial({color:0xffb249,depthTest:false}))
      add(line)
    }
    const active=this.transform
    // Ground ink is a footprint. Drawing one box per plant obscures the
    // boundary and adds a draw call per sample. Surface picks still show IDs.
    const groundInk=this.stroke&&!this.stroke.surface&&this.stroke.tool!=='line'
    const chosen=active?[active.id]:groundInk?[]:this.selection
    const layer=chosen.length===1&&!active?s.site.world.nodes.find(n=>n.id===chosen[0]):undefined
    const border=(points:XZ[],color:number)=>{
      const path=points.map(p=>V(...v3(p,s.site.ground.height(p)+.08)))
      add(new T.LineLoop(new T.BufferGeometry().setFromPoints(path),new T.LineBasicMaterial({color,depthTest:false})))
    }
    if(layer?.body.kind==='scatter'&&layer.body.grove)border(layer.body.area.map(p=>worldXZ(layer,p)),0xffce7d)
    else for(const id of chosen){
      const box=s.boxes.get(id)?.clone()
      if(!box||box.isEmpty())continue
      box.expandByScalar(.04)
      if(active)box.translate(V(active.delta[0],0,active.delta[1]))
      const helper=new T.Box3Helper(box,new T.Color(active?0x65efcb:0xffce7d))
      const mat=helper.material as T.LineBasicMaterial
      mat.transparent=true;mat.opacity=.9;mat.depthTest=false
      add(helper)
    }
    if(this.trace.length){
      const path=this.trace.map(([u,v])=>V(u*2-1,1-v*2,0).unproject(this.camera))
      if(this.tool==='loop')path.push(path[0])
      add(new T.Line(new T.BufferGeometry().setFromPoints(path),new T.LineBasicMaterial({color:0x66facb,depthTest:false})))
      return
    }
    if(!this.points.length&&this.stroke?.surface){
      const points=this.stroke.surface.samples.map(p=>V(...p))
      add(new T.Points(new T.BufferGeometry().setFromPoints(points),new T.PointsMaterial({color:0x66facb,size:5,sizeAttenuation:false,depthTest:false})))
      return
    }
    const stroke=this.points.length?{points:this.points,tool:this.tool,radius:this.radius}:this.stroke
    if(!stroke)return
    if(stroke.tool==='brush'&&!this.points.length){
      border(outline({points:stroke.points,radius:stroke.radius,tool:'brush'}),0x66facb)
      return
    }
    const coords=stroke.points.map(p=>V(...v3(p,s.site.ground.height(p)+.08)))
    if(stroke.tool==='loop')coords.push(coords[0].clone())
    const line=(pts:T.Vector3[])=>{
      add(new T.Line(new T.BufferGeometry().setFromPoints(pts),new T.LineBasicMaterial({color:0x66facb,depthTest:false})))
    }
    if(coords.length>1)line(coords)
    if(stroke.tool==='brush') {
      let last:T.Vector3|undefined
      for(const p of coords){
        if(last&&p.distanceTo(last)<stroke.radius*.55&&p!==coords.at(-1))continue
        line(Array.from({length:33},(_,i)=>V(Math.cos(i*Math.PI/16),0,Math.sin(i*Math.PI/16)).multiplyScalar(stroke.radius).add(p)))
        last=p
      }
    }
  }
  beginPlayer(camera:T.PerspectiveCamera){
    if(this.player||!this.scene||!this.ready)throw Error('地图视口暂时不可用。')
    this.fit()
    camera.aspect=this.dimension
    camera.updateProjectionMatrix()
    this.cancel()
    this.control.enabled=false
    this.held.clear()
    this.gl.setAnimationLoop(null)
    this.player=camera
    this.scene.setPass('beauty')
    this.last=performance.now()
    this.cameraCut++
  }
  renderPlayer(camera:T.PerspectiveCamera){
    if(this.player!==camera)return
    const now=performance.now()
    this.time+=Math.min(.1,(now-this.last)/1000)
    this.cache.clock.value=this.time
    this.last=now
    this.draw()
  }
  endPlayer(camera:T.PerspectiveCamera){
    if(this.player!==camera)return
    this.player=undefined
    this.fit()
    this.control.enabled=this.lens!=='walk'
    this.held.clear()
    this.setPass(this.pass)
    this.last=performance.now()
    this.cameraCut++
    this.gl.setAnimationLoop(this.animate)
  }
  private animate=(ms:number)=>{
    const dt=Math.min(.09,(ms-this.last)/1000)
    this.last=ms
    if(!this.scene)return
    if(this.lens==='walk')this.updateWalk(dt)
    else this.control.update()
    this.placement.update(dt)
    this.refreshPlacement(ms)
    if(this.paused&&!this.modified)return
    if(!this.paused)this.time+=dt
    this.cache.clock.value=this.time
    if(!this.modified&&ms-this.interval<32)return
    this.interval=ms
    this.draw()
    const next=performance.now()
    this.fps=.92*this.fps+.08*(1000/(next-this.started||1))
    this.started=next
  }
  draw(includePlacement=true){
    const s=this.scene
    if(!s)return
    // Changing a canvas dimension clears its color buffer. Keep the last
    // picture visible until this draw can replace it in the same task.
    if(this.layoutSize.x&&!this.layoutSize.equals(this.gl.getSize(this.bufferSize)))
      this.gl.setSize(this.layoutSize.x,this.layoutSize.y,false)
    this.modified=false
    const camera=this.player??this.camera
    if(this.player&&this.player.aspect!==this.dimension){
      this.player.aspect=this.dimension
      this.player.updateProjectionMatrix()
    }
    if((!this.player&&this.lens==='map')||s.blank)this.gl.render(s.scene,camera)
    else this.film.render(this.gl,s.scene,camera,s.lighting,!!this.player||this.pass==='beauty')
    if(this.player)return
    this.onPicture?.(this.canvas)
    const guide=this.placement.group,visible=guide.visible
    const showGuide=includePlacement&&!this.paused&&visible
    if(this.overlay.children.length>1||showGuide){
      guide.visible=showGuide
      this.gl.autoClear=false
      try{this.gl.clearDepth();this.gl.render(this.overlay,this.camera)}
      finally{this.gl.autoClear=true;guide.visible=visible}
    }
  }
  /** Same camera, simulation clock and World for every offline pass.
   * Use only on a dedicated paused viewport, never the editing canvas. */
  renderAt(view:View,seconds:number,pass:Pass){
    if(!this.paused)throw Error('请使用暂停的独立采样视口。')
    this.time=this.cache.clock.value=seconds
    this.lens=view.ortho?'map':'orbit'
    this.camera=makeCamera(view,this.dimension)
    this.setPass(pass)
    this.draw()
  }
  async capture():Promise<Blob>{
    this.clearDecor()
    this.draw(false)
    this.decorate()
    return new Promise((ok,no)=>this.canvas.toBlob(b=>b?ok(b):no(Error('无法读取视口。')),'image/png'))
  }
  dispose(){
    this.events.abort();this.generation++
    this.gl.setAnimationLoop(null)
    this.placement.dispose()
    this.clearDecor()
    this.control.dispose();this.resize.disconnect()
    this.releaseSurfaces()
    for(const v of this.loaded.values())v.dispose()
    this.film.dispose();this.cache.dispose();this.gl.dispose()
  }
}
