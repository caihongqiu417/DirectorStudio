import * as T from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { clamp, deg, walker, worldXZ, type Compiled, type XZ, type XYZ } from '../../sdk/index.js'
import { terrainGrid } from '../../sdk/terrain-grid.js'
import { Palette, TextureBank, V, disposeGeometry } from '../kit.js'
import { primitive, polygon, ribbon } from '../routes.js'
import { building } from '../architecture.js'
import { Models, instanceGroups, type Media } from '../library.js'

// This drafting surface follows the same metre samples as ground picking.
// One shader pass retains the grid below shadows, even at grazing angles.
function board(site:Compiled) {
  const {span,relief}=site.world.terrain
  const segments=relief||site.ground.masks.length||site.ground.pads.length||site.ground.roads.size
    ?terrainGrid(span).divisions:1
  const geometry=new T.PlaneGeometry(span,span,segments,segments).rotateX(-Math.PI/2)
  const p=geometry.attributes.position
  for(let i=0;i<p.count;i++)p.setY(i,site.ground.height([p.getX(i),p.getZ(i)]))
  geometry.computeVertexNormals()
  const mat=new T.MeshLambertMaterial({color:0xebe8e1})
  mat.onBeforeCompile=s=>{
    s.vertexShader='varying vec2 xz;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n xz=position.xz;')
    s.fragmentShader=`
      varying vec2 xz;
      float grid(vec2 p,float w){
        vec2 d=max(fwidth(p),vec2(1.e-5));
        vec2 f=abs(fract(p-.5)-.5)/d;
        vec2 g=(1.-smoothstep(vec2(0.),vec2(w),f))*(1.-smoothstep(.12,.58,d));
        return max(g.x,g.y);
      }
    `+s.fragmentShader.replace('#include <map_fragment>',`
      diffuseColor.rgb*=1.-.14*grid(xz,1.)-.12*grid(xz/5.,1.25);
      vec2 axes=1.-smoothstep(vec2(.1),vec2(1.4),abs(xz)/max(fwidth(xz),vec2(1.e-5)));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.17,.4,.39),.58*axes.x);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.58,.25,.12),.58*axes.y);
    `)
  }
  const plane=new T.Mesh(geometry,mat)
  plane.receiveShadow=true
  return plane
}

async function layer(site:Compiled,maps:TextureBank,models:Models,media:Media){
  const pal=new Palette(site.world,maps)
  const surfaces=new Set<T.MeshStandardMaterial>()
  const objects=new T.Group(),root=new T.Group(),floor=board(site)
  const lake=new T.MeshLambertMaterial({color:0x81afa9,side:T.DoubleSide})
  const boxes=new Map<string,T.Box3>()
  const shapes=new Map<string,T.Object3D>()
  const bounds=new T.Box3()
  root.add(objects,floor)
  function dispose(){
    disposeGeometry(root)
    pal.dispose()
    surfaces.forEach(m=>m.dispose())
    floor.material.dispose()
    lake.dispose()
  }
  function addBox(id:string,box:T.Box3){
    boxes.set(id,box)
    bounds.union(box)
  }
  try {
    // The board has its own finish. Avoid decoding unrelated terrain textures.
    const used=new Set<Parameters<TextureBank['load']>[0]>()
    for(const {body:b} of site.objects){
      if('surface' in b&&b.kind!=='patch')used.add(b.surface)
      if(b.kind==='building')for(const m of [b.wall,b.trim,b.tiles,'cement','stone','ashlar','wood','board'] as const)used.add(m)
      if(b.kind==='path')for(const m of ['stone','wood','ashlar','board','paving'] as const)used.add(m)
    }
    const [instances]=await Promise.all([models.instances(site,media),...Array.from(used,s=>maps.load(s))])
    for(const {model,matrix,node} of instances){
      const box=new T.Box3()
      for(const {geometry} of model.parts) {
        if(!geometry.boundingBox)geometry.computeBoundingBox()
        box.union(geometry.boundingBox!.clone().applyMatrix4(matrix))
      }
      addBox(node.id,box)
    }
    objects.add(instanceGroups(instances))
    const {span,water}=site.world.terrain
    if(water!==null){
      const sheet=new T.Mesh(new T.PlaneGeometry(span,span).rotateX(-Math.PI/2),lake)
      sheet.position.y=water
      root.add(sheet)
    }
    for(const n of site.objects){
      const b=n.body
      let obj:T.Object3D
      switch(b.kind){
        case 'shape':
          obj=primitive(b,pal)
          shapes.set(n.id,obj)
          break
        case 'building':obj=building(b,pal,n.name,n.id);break
        case 'path':{
          obj=ribbon(site.ground,site.ground.roads.get(n.id)!,pal)
          if(obj instanceof Reflector){
            // Orthographic review uses the river geometry without a second camera.
            const sheet=new T.Mesh(obj.geometry,lake)
            sheet.position.copy(obj.position)
            sheet.rotation.copy(obj.rotation)
            obj.dispose()
            obj=sheet
          }
          break
        }
        case 'patch':
          if(b.mode!=='water')continue
          obj=new T.Mesh(polygon(b.area.map(p=>worldXZ(n,p)),n.position[1]+b.amount),lake)
          break
        default:continue
      }
      if(b.kind!=='path'&&b.kind!=='patch'){
        obj.position.fromArray(n.position)
        const [x,y,z]=n.rotation
        obj.rotation.set(x*deg,y*deg,z*deg,'YXZ')
        obj.scale.fromArray(n.scale)
      }
      obj.traverse(m=>{
        if(!(m instanceof T.Mesh))return
        m.userData.id=n.id
        if(n.tint!=='#ffffff'&&m.material instanceof T.MeshStandardMaterial){
          m.material=m.material.clone()
          m.material.color.multiply(new T.Color(n.tint))
          surfaces.add(m.material)
        }
      })
      objects.add(obj)
      addBox(n.id,new T.Box3().setFromObject(obj))
    }
    root.updateMatrixWorld(true)
    return {site,root,floor,boxes,shapes,bounds,dispose}
  } catch(error){
    dispose()
    throw error
  }
}

/** Orthographic construction view. Camera state belongs to the user, never
 * to a preview. Only an explicit camera command can change the framing. */
export class AssemblyView {
  private scene=new T.Scene()
  private camera=new T.OrthographicCamera()
  private renderer:T.WebGLRenderer
  private sun=new T.DirectionalLight(0xfff0d9,2.1)
  private maps=new TextureBank()
  private models=new Models({value:0})
  private overlay=new T.Group()
  private shown?:Awaited<ReturnType<typeof layer>>
  private observer:ResizeObserver
  private control=new AbortController()
  private generation=0
  private raf=0
  private target=V()
  private width=32
  private yaw=0
  private elevation=90
  private selection?:string
  private points:XZ[]=[]
  private closed=false
  private drawing=false
  private hover?:XZ
  private tracing=false
  private requested?:Parameters<AssemblyView['view']>[0]

  constructor(private canvas:HTMLCanvasElement,onPick:(id:string|undefined,point:XZ)=>void,private media:Media=new Map()){
    const r=this.renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'low-power'})
    r.setPixelRatio(Math.min(1.5,window.devicePixelRatio))
    r.shadowMap.enabled=true
    r.shadowMap.type=T.PCFShadowMap
    r.shadowMap.autoUpdate=false
    this.scene.background=new T.Color(0xd4d2ca)
    this.sun.castShadow=true
    this.sun.shadow.mapSize.set(1024,1024)
    this.sun.shadow.bias=-.00025
    this.sun.shadow.radius=2.2
    const rim=new T.DirectionalLight(0xe6f8ff,.76)
    rim.position.set(2,1,-2)
    this.scene.add(new T.HemisphereLight(0xf3f9ff,0xffebd7,1.54),rim,this.sun,this.sun.target,this.overlay)
    this.observer=new ResizeObserver(()=>{
      r.setSize(Math.max(1,canvas.clientWidth),Math.max(1,canvas.clientHeight),false)
      this.invalidate()
    })
    this.observer.observe(canvas)
    canvas.style.touchAction='none'
    const opts={signal:this.control.signal}
    let pointer:{id:number,x:number,y:number,pan:boolean,moved:boolean}|undefined
    canvas.addEventListener('contextmenu',e=>e.preventDefault(),opts)
    canvas.addEventListener('pointerdown',e=>{
      if(pointer||this.tracing)return
      canvas.setPointerCapture(e.pointerId)
      pointer={id:e.pointerId,x:e.clientX,y:e.clientY,pan:!!e.button||e.shiftKey||this.elevation===90,moved:false}
    },opts)
    canvas.addEventListener('pointermove',e=>{
      if(this.tracing)return
      if(!pointer){
        if(this.drawing){this.hover=this.pick(e)?.point;this.invalidate()}
        return
      }
      if(e.pointerId!==pointer.id)return
      const dx=e.clientX-pointer.x,dy=e.clientY-pointer.y
      if(!pointer.moved&&Math.hypot(dx,dy)<4)return
      pointer.moved=true
      pointer.x=e.clientX
      pointer.y=e.clientY
      this.hover=undefined
      if(pointer.pan){
        const k=this.width/canvas.clientWidth
        this.target.addScaledVector(V(1,0,0).applyQuaternion(this.camera.quaternion),-dx*k)
        this.target.addScaledVector(V(0,1,0).applyQuaternion(this.camera.quaternion),dy*k)
      }else{
        this.yaw-=dx*.36
        this.elevation=clamp(this.elevation+dy*.32,2,88)
      }
      this.invalidate()
    },opts)
    canvas.addEventListener('pointerup',e=>{
      if(pointer?.id!==e.pointerId)return
      if(!pointer.moved&&!e.button){
        const hit=this.pick(e)
        if(hit)onPick(hit.id,hit.point)
      }
      pointer=undefined
    },opts)
    canvas.addEventListener('lostpointercapture',()=>{pointer=undefined},opts)
    canvas.addEventListener('pointerleave',()=>{this.hover=undefined;this.invalidate()},opts)
    canvas.addEventListener('wheel',e=>{
      e.preventDefault()
      if(this.tracing)return
      this.width=clamp(this.width*Math.exp(clamp(e.deltaY*.0013,-.5,.5)),1,8192)
      this.invalidate()
    },{...opts,passive:false})
  }

  show(site:Compiled){
    const generation=++this.generation
    this.canvas.dataset.state='loading'
    void layer(site,this.maps,this.models,this.media).then(next=>{
      if(generation!==this.generation){next.dispose();return}
      if(this.shown){this.scene.remove(this.shown.root);this.shown.dispose()}
      this.shown=next
      this.scene.add(next.root)
      const radius=Math.max(6,next.bounds.getSize(V()).length()*.64)
      next.bounds.getCenter(this.sun.target.position)
      this.sun.position.copy(this.sun.target.position).addScaledVector(V(-.65,1,.52),radius*2)
      const shadow=this.sun.shadow
      shadow.normalBias=radius/1024
      Object.assign(shadow.camera,{left:-radius,right:radius,top:radius,bottom:-radius,near:.1,far:radius*5})
      shadow.camera.updateProjectionMatrix()
      this.renderer.shadowMap.needsUpdate=true
      this.canvas.dataset.state='painting'
      if(this.requested)this.view(this.requested)
      this.invalidate()
    }).catch(error=>{
      if(generation!==this.generation)return
      this.canvas.dataset.state='error'
      this.canvas.dispatchEvent(new CustomEvent('assemblyerror',{detail:String(error)}))
    })
  }

  mark(id:string|undefined,points:XZ[],closed:boolean,drawing:boolean){
    this.selection=id
    this.points=points
    this.closed=closed
    this.drawing=drawing
    this.hover=undefined
    this.canvas.style.cursor=drawing?'crosshair':'grab'
    this.invalidate()
  }

  view(mode:'front'|'back'|'plan'|'fit'){
    this.requested=this.canvas.dataset.state==='loading'?mode:undefined
    const box=this.shown?.bounds
    this.yaw=mode==='plan'?0:mode==='back'?205:mode==='front'?25:42
    this.elevation=mode==='plan'?90:mode==='fit'?38:21
    if(mode==='plan'||!box||box.isEmpty()){
      this.width=32
      if(!box||box.isEmpty())this.target.set(0,0,0)
    }else{
      box.getCenter(this.target)
      this.updateCamera()
      const size=box.clone().applyMatrix4(this.camera.matrixWorldInverse).getSize(V())
      this.width=Math.max(4,1.2*size.x,1.2*size.y*this.aspect)
    }
    this.invalidate()
  }

  /** Replay equal-time foot positions in world metres. Occlusion is tested
   * against the displayed geometry before choosing a fixed review angle. */
  async trace(feet:XYZ[],seconds:number):Promise<number>{
    if(this.tracing||!this.shown||this.canvas.dataset.state!=='ready'||this.control.signal.aborted)
      throw Error('请等视口准备好再试走。')
    if(!(seconds>0&&Number.isFinite(seconds))||feet.length<2||feet.some(p=>p.length!==3||!p.every(Number.isFinite)))
      throw Error('试走需要至少两个脚底位置和有效的时长。')
    const generation=this.generation
    const path=feet.map(p=>V(...p)),start=path[0],end=path.at(-1)!
    const {radius,height}=walker
    const focus=new T.Box3().setFromPoints(path)
    const centre=focus.getCenter(V()),size=focus.getSize(V())
    const heading=Math.atan2(end.x-start.x,end.z-start.z)/deg
    const pitch=16
    let yaw=heading,best=-1
    // An enclosed courtyard can hide the whole opening from one side.
    // Prefer a three-quarter view, then try the other side or a narrower angle.
    const ray=new T.Raycaster()
    for(const offset of [26,-26,154,-154,15,-15,165,-165]){
      const direction=V(0,0,1).applyEuler(new T.Euler(-pitch*deg,(heading+offset)*deg,0,'YXZ'))
      let visible=0
      for(const p of [start,path[Math.floor(path.length/2)],end])for(const y of [.06,height/2,height-.1]){
        ray.set(V(p.x,p.y+y,p.z),direction)
        if(!ray.intersectObject(this.shown.root,true).length)visible++
      }
      if(visible>best){best=visible;yaw=heading+offset}
      if(best===9)break
    }

    const marker=new T.Group()
    const capsule=new T.Mesh(new T.CapsuleGeometry(radius,height-2*radius,12,32),
      new T.MeshStandardMaterial({color:0xff6111,emissive:0xff5706,emissiveIntensity:.27,roughness:.43}))
    capsule.position.y=height/2
    capsule.receiveShadow=true
    const foot=new T.Mesh(new T.RingGeometry(radius*.76,radius,48),
      new T.MeshBasicMaterial({color:0xff9c2b,side:T.DoubleSide}))
    foot.rotation.x=-Math.PI/2
    foot.position.y=.008
    marker.add(capsule,foot)
    this.scene.add(marker)
    const saved={target:this.target.clone(),width:this.width,yaw:this.yaw,elevation:this.elevation}
    this.tracing=true
    this.overlay.visible=false
    this.yaw=yaw
    this.elevation=pitch
    this.target.copy(centre)
    this.target.y+=height*.64
    const run=Math.hypot(size.x,size.z)
    this.width=Math.max(run+2,(height+size.y+run*Math.sin(pitch*deg)+1.15)*this.aspect)
    let frames=0
    const next=()=>new Promise<number>(resolve=>requestAnimationFrame(resolve))
    try{
      const first=await next()
      let time=first
      while(this.generation===generation){
        const index=clamp((time-first)/(1000*seconds))*(path.length-1)
        const i=Math.min(path.length-2,Math.floor(index))
        marker.position.lerpVectors(path[i],path[i+1],index-i)
        this.updateCamera()
        this.renderer.render(this.scene,this.camera)
        frames++
        time=await next()
        if(index===path.length-1)break
      }
      return frames
    }finally{
      this.scene.remove(marker)
      disposeGeometry(marker)
      capsule.material.dispose()
      foot.material.dispose()
      this.tracing=false
      this.overlay.visible=true
      this.target.copy(saved.target)
      this.width=saved.width
      this.yaw=saved.yaw
      this.elevation=saved.elevation
      this.updateCamera()
      if(this.generation===generation)this.renderer.render(this.scene,this.camera)
      else this.invalidate()
    }
  }

  private get aspect(){return (this.canvas.clientWidth||1)/(this.canvas.clientHeight||1)}
  private updateCamera(){
    const c=this.camera,half=this.width/2
    const distance=Math.max(64,(this.shown?.site.world.terrain.span??0)*2,this.width*2,this.shown?.bounds.getSize(V()).length()??0)
    Object.assign(c,{left:-half,right:half,bottom:-half/this.aspect,top:half/this.aspect,near:.01,far:distance*3})
    c.rotation.set(-this.elevation*deg,this.yaw*deg,0,'YXZ')
    c.position.copy(this.target).addScaledVector(V(0,0,1).applyQuaternion(c.quaternion),distance)
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
  }
  /** Pixel position relative to the canvas for tools that annotate a measured point. */
  project(point:XYZ):XZ{
    this.updateCamera()
    const {x,y}=V(...point).project(this.camera)
    return [(x+1)*this.canvas.clientWidth/2,(1-y)*this.canvas.clientHeight/2]
  }
  private pick(e:PointerEvent){
    if(this.tracing||!this.shown||this.canvas.dataset.state!=='ready')return
    this.updateCamera()
    const rect=this.canvas.getBoundingClientRect(),ray=new T.Raycaster()
    ray.setFromCamera(new T.Vector2(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height),this.camera)
    const hit=ray.intersectObject(this.drawing?this.shown.floor:this.shown.root,true)[0]
    if(!hit)return
    const data=hit.object.userData
    const id=hit.instanceId===undefined?data.id:data.ids?.[hit.instanceId]
    return {id:id as string|undefined,point:[hit.point.x,hit.point.z] as XZ}
  }

  private clearOverlay(){
    this.overlay.traverse(o=>{
      if(o instanceof T.Mesh||o instanceof T.Line){o.geometry.dispose();o.material.dispose()}
    })
    this.overlay.clear()
  }
  private guides(){
    this.clearOverlay()
    if(!this.shown)return
    const selected=this.selection&&this.shown.boxes.get(this.selection)
    if(selected&&!this.drawing){
      // A world-aligned bounding box on a long oblique wall can extend
      // across the whole doorway. Trace its cut edges instead.
      const shape=this.shown.shapes.get(this.selection!)
      if(shape)shape.traverse(m=>{
        if(!(m instanceof T.Mesh))return
        const edge=new T.LineSegments(new T.EdgesGeometry(m.geometry),
          new T.LineBasicMaterial({color:0xff6728,transparent:true,opacity:.94,depthWrite:false,depthTest:false}))
        edge.applyMatrix4(m.matrixWorld)
        this.overlay.add(edge)
      })
      else this.overlay.add(new T.Box3Helper(selected.clone().expandByScalar(.025),0xd9561f))
    }
    if(!this.drawing&&!this.points.length)return
    const pixel=this.width/(this.canvas.clientWidth||1)
    const at=([x,z]:XZ)=>V(x,this.shown!.site.ground.height([x,z]),z)
    const points=this.points.map(at)
    const stroke=(list:T.Vector3[],color:number,dashed=false)=>{
      const style={color,depthTest:false,depthWrite:false,transparent:true}
      const mat=dashed?new T.LineDashedMaterial({...style,dashSize:7*pixel,gapSize:4*pixel}):new T.LineBasicMaterial(style)
      const line=new T.Line(new T.BufferGeometry().setFromPoints(list),mat)
      line.computeLineDistances()
      line.renderOrder=1
      this.overlay.add(line)
    }
    if(points.length>1)stroke(this.closed?[...points,points[0]]:points,0x047268)
    if(this.drawing&&this.hover&&points.length)stroke([points.at(-1)!,at(this.hover)],0x225e59,true)
    for(const [i,p] of points.entries()){
      const dot=new T.Mesh(new T.CircleGeometry((i?5:6)*pixel,20),
        new T.MeshBasicMaterial({color:i?0x087668:0xe36c36,depthTest:false,depthWrite:false,transparent:true}))
      dot.position.copy(p)
      dot.quaternion.copy(this.camera.quaternion)
      dot.renderOrder=2
      this.overlay.add(dot)
    }
  }
  private invalidate(){
    if(this.tracing||this.raf||this.control.signal.aborted)return
    this.raf=requestAnimationFrame(()=>{
      this.raf=0
      if(this.tracing||!this.shown)return
      this.updateCamera()
      this.guides()
      this.renderer.render(this.scene,this.camera)
      if(this.canvas.dataset.state==='painting')this.canvas.dataset.state='ready'
    })
  }
  dispose(){
    ++this.generation
    this.control.abort()
    this.observer.disconnect()
    cancelAnimationFrame(this.raf)
    this.clearOverlay()
    this.shown?.dispose()
    this.sun.dispose()
    this.maps.dispose()
    void this.models.dispose()
    this.renderer.dispose()
  }
}
