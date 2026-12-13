import * as T from 'three'
import {owner} from './roof.js'
import {smoothCurve} from './curve-smooth.js'
import {Reflector} from 'three/addons/objects/Reflector.js'
import {Palette,TextureBank} from '../../renderer/kit.js'
import {polygon,primitive,ribbon} from '../../renderer/routes.js'
import {building} from '../../renderer/architecture.js'
import {clamp,deg,dist,horizontal,worldXZ,type Compiled,type XYZ,type XZ} from '../../sdk/index.js'
import {check} from '../../sdk/assembly-query.js'

export type Screen=[number,number]
type MatrixCamera=T.PerspectiveCamera|T.OrthographicCamera
const up=new T.Vector3(0,1,0)
const xyz=(v:T.Vector3):XYZ=>[v.x,v.y,v.z]
export function ray(camera:MatrixCamera,p:Screen,w:number,h:number){
  const cast=new T.Raycaster()
  cast.setFromCamera(new T.Vector2(p[0]/w*2-1,1-p[1]/h*2),camera)
  return cast
}
export function onPlane(cast:T.Raycaster,plane:T.Plane){
  const hit=cast.ray.intersectPlane(plane,new T.Vector3())
  check(hit&&Math.abs(cast.ray.direction.dot(plane.normal))>.07,'视角太平，换个方向或切到俯视再画。')
  return xyz(hit)
}

function floorFor(site:Compiled){
  const {span,relief}=site.world.terrain
  const n=relief||site.ground.masks.length||site.ground.roads.size||site.ground.pads.length?
    clamp(Math.ceil(span/.5),36,220):1
  const geo=new T.PlaneGeometry(span,span,n,n).rotateX(-Math.PI/2)
  const pos=geo.attributes.position
  for(let i=0;i<pos.count;i++)pos.setY(i,site.ground.height([pos.getX(i),pos.getZ(i)]))
  geo.computeVertexNormals()
  const mat=new T.MeshLambertMaterial({color:0xc3cbd1})
  mat.onBeforeCompile=s=>{
    s.vertexShader='varying vec2 plan;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n plan=position.xz;')
    s.fragmentShader='varying vec2 plan;\nfloat lineAt(vec2 p){vec2 w=max(fwidth(p),vec2(.0001));vec2 q=(1.-smoothstep(vec2(.0),vec2(1.),abs(fract(p+.5)-.5)/w))*(1.-smoothstep(.15,.6,w));return max(q.x,q.y);}\n'+
      s.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\ndiffuseColor.rgb*=1.-.13*lineAt(plan)-.14*lineAt(plan/5.);')
  }
  const floor=new T.Mesh(geo,mat)
  floor.receiveShadow=true
  return floor
}

export class View{
  private engine:T.WebGLRenderer
  private scene=new T.Scene()
  private objects=new T.Group()
  private floor!:ReturnType<typeof floorFor>
  private sun=new T.DirectionalLight(0xfff3df,2.15)
  private pal?:Palette
  private mats=new Map<number,T.MeshLambertMaterial>()
  private size=30
  private angle=0
  private pitch=42
  private cache?:{site:Compiled,id:string,open:boolean,flight:number}
  private savedFrame?:{target:XYZ,size:number,angle:number,pitch:number,plan:boolean}
  private target=new T.Vector3()
  private plan=true
  camera:MatrixCamera=new T.PerspectiveCamera()
  get w(){return this.canvas.clientWidth}
  get h(){return this.canvas.clientHeight}
  get scale(){return this.size/this.w}
  get top(){return this.plan}
  constructor(readonly canvas:HTMLCanvasElement){
    const renderer=this.engine=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'low-power'})
    renderer.shadowMap.enabled=true
    renderer.shadowMap.autoUpdate=false
    renderer.shadowMap.type=T.PCFShadowMap
    const shadow=this.sun.shadow
    shadow.mapSize.set(1024,1024)
    shadow.normalBias=.028
    shadow.bias=-.0002
    this.sun.castShadow=true
    this.scene.background=new T.Color(0xd9e2e9)
    this.scene.add(this.objects,this.sun,this.sun.target,new T.HemisphereLight(0xf0f7ff,0x9ba9c0,1.85))
  }
  private material(color:number){
    if(!this.mats.has(color))this.mats.set(color,new T.MeshLambertMaterial({color,side:T.DoubleSide}))
    return this.mats.get(color)!
  }
  show(site:Compiled,id:string,open=false,flight=0){
    if(this.cache?.site===site&&this.cache.id===id&&this.cache.open===open&&this.cache.flight===flight)return
    if(!flight&&this.savedFrame){
      const f=this.savedFrame
      this.angle=f.angle;this.pitch=f.pitch;this.plan=f.plan;this.savedFrame=undefined
      this.frame(f.target,f.size)
    }
    this.cache={site,id,open,flight}
    this.engine.shadowMap.needsUpdate=true
    this.pal?.dispose()
    this.objects.traverse(o=>{if(o instanceof T.Mesh)o.geometry.dispose()})
    this.objects.clear()
    if(this.floor){this.scene.remove(this.floor);this.floor.geometry.dispose();this.floor.material.dispose()}
    this.floor=floorFor(site)
    this.scene.add(this.floor)
    const pal=this.pal=new Palette(site.world,new TextureBank())
    const {span,water}=site.world.terrain
    if(water!==null){
      const sea=new T.Mesh(new T.PlaneGeometry(span,span).rotateX(-Math.PI/2),this.material(0x7bafc7))
      sea.position.y=water;this.objects.add(sea)
    }
    const obstacles=new Map(site.obstacles.map(o=>[o.id,o]))
    for(const n of site.objects){
      const b=n.body,parent=owner(n)
      if(flight&&(parent!==id||!['guard','tread','trim'].some(key=>n.id.startsWith(id+'_roof_'+key+flight+'_'))))continue
      if(open&&parent===id&&!/_roof_(courtwall|courtlintel|upperwall|upperlintel|guard|tread|trim)/.test(n.id)&&n.name!=='楼板')continue
      let obj:T.Object3D,color=0xf8f6ee
      if(b.kind==='shape'||b.kind==='building'){
        obj=b.kind==='shape'?primitive(b,pal):building(b,pal,n.name,n.id)
        obj.position.fromArray(n.position)
        obj.rotation.set(n.rotation[0]*deg,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ')
        obj.scale.fromArray(n.scale)
        if(b.kind==='shape'&&b.surface==='wood')color=0x9aabb5
        if(n.id===id||n.group==='拼造型 '+id)color=color===0x9aabb5?0x468c88:0xfff9e9
        if(parent&&b.kind==='shape'){
          const trim=n.id.slice(parent.length+6)
          const clay=b.surface==='terracotta'
          color=trim.startsWith('tread')?(n.name==='转身平台'?0xae7048:0xd79d63):
            trim.startsWith('guard')?0x2f5559:trim.startsWith('trim')?0x895435:trim.startsWith('upper')?0xf3ebdc:
            trim.startsWith('lining')?0xffefd6:trim.startsWith('rib')?0xa67950:n.name==='楼板'?0xd9c4a4:
            trim.startsWith('face')?(clay?0xbd6141:0x506779):
            trim.startsWith('seam')?(clay?0xea9269:0x889fae):
            /^(end|rim|courtwall(?!frame)|courtlin|tower)/.test(trim)?0xf7e7cf:
            b.surface==='metal'?0x2f414e:b.surface==='wood'?0x86593e:0xe4dbc7
        }
      }else if(b.kind==='path'){
        obj=ribbon(site.ground,site.ground.roads.get(n.id)!,pal)
        color=0x93a0ab
        if(obj instanceof Reflector){
          const sheet=new T.Mesh(obj.geometry,this.material(0x7bafc7))
          sheet.position.copy(obj.position);obj.dispose();obj=sheet;color=0x7bafc7
        }
      }else if(b.kind==='prop'){
        const o=obstacles.get(n.id),item=site.library.get(b.asset)
        const dy=o?o.high-o.low:(b.height??item?.height??1)*n.scale[1]
        const radius=item?.radius??.3
        const [w,d]=o?.half??[radius,radius]
        obj=new T.Mesh(o?.round?new T.CylinderGeometry(w,w,dy,10):new T.BoxGeometry(2*w,dy,2*d),this.material(0x889d99))
        const [x,z]=o?.center??horizontal(n.position)
        obj.position.set(x,(o?.low??n.position[1])+dy/2,z)
        obj.rotation.y=(o?.yaw??n.rotation[1])*deg
        color=0x889d99
      }else if(b.kind==='patch'&&b.mode==='water'){
        obj=new T.Mesh(polygon(b.area.map(p=>worldXZ(n,p)),n.position[1]+b.amount),this.material(0x7bafc7))
        color=0x7bafc7
      }else continue
      obj.traverse(m=>{
        if(!(m instanceof T.Mesh))return
        m.userData.id=n.id;m.castShadow=m.receiveShadow=true
        m.material=this.material(b.kind==='building'&&m.material.userData.materialId===b.tiles?0x536d80:color)
      })
      obj.userData.owner=parent??(n.group?.startsWith('拼造型 ')?n.group.slice(4):n.id)
      this.objects.add(obj)
    }
    this.objects.updateMatrixWorld(true)
    smoothCurve(this.objects)
    if(flight){
      const box=new T.Box3().setFromObject(this.objects),size=box.getSize(new T.Vector3())
      if(!box.isEmpty()){
        this.savedFrame??={target:xyz(this.target),size:this.size,angle:this.angle,pitch:this.pitch,plan:this.plan}
        this.plan=false;this.angle=size.x>size.z?24:62;this.pitch=26
        this.frame(xyz(box.getCenter(new T.Vector3())),Math.max(size.y*2.35,size.length()*1.6))
      }
    }
    this.draw()
  }
  draw(){
    this.engine.render(this.scene,this.camera)
  }
  frame(focus?:XYZ,span?:number){
    if(focus)this.target.fromArray(focus)
    if(span)this.size=clamp(span,4,280)
    const aspect=this.w/this.h,r=this.size/2,t=r/aspect
    this.engine.setSize(this.w,this.h,false)
    if(this.plan){
      this.camera=new T.OrthographicCamera(-r,r,t,-t,.05,2000)
      this.camera.position.copy(this.target).add(new T.Vector3(0,800,0))
      this.camera.up.set(0,0,-1)
    }else{
      const fov=43
      this.camera=new T.PerspectiveCamera(fov,aspect,.05,2200)
      this.camera.position.setFromSphericalCoords(t/Math.tan(fov*deg/2),(90-this.pitch)*deg,this.angle*deg).add(this.target)
    }
    this.camera.lookAt(this.target);this.camera.updateMatrixWorld()
    const s=this.size*.9
    this.sun.position.copy(this.target).add(new T.Vector3(-s,s*1.45,s*.65))
    this.sun.target.position.copy(this.target)
    Object.assign(this.sun.shadow.camera,{left:-s,right:s,top:s,bottom:-s,far:s*5})
    this.sun.shadow.camera.updateProjectionMatrix()
    this.engine.shadowMap.needsUpdate=true
    this.draw()
  }
  change(mode:'俯视'|'斜看'|'背面'){
    this.plan=mode==='俯视'
    if(mode==='背面')this.angle+=180
    if(mode==='斜看'){this.angle=22;this.pitch=37}
    this.frame()
  }
  orbit(dx:number,dy:number){
    this.plan=false;this.angle-=dx*.38;this.pitch=clamp(this.pitch+dy*.35,8,83)
    this.frame()
  }
  zoom(delta:number){this.frame(undefined,this.size*Math.exp(delta*.001))}
  pan(dx:number,dy:number){
    const yaw=this.plan?0:this.angle*deg
    this.target.x-=this.scale*(dx*Math.cos(yaw)+dy*Math.sin(yaw))
    this.target.z-=this.scale*(dy*Math.cos(yaw)-dx*Math.sin(yaw))
    this.frame()
  }
  get heading(){return this.plan?0:this.angle*deg}
  fit(id:string){
    const visible=this.objects.children.filter(o=>o.userData.owner)
    const chosen=visible.filter(o=>o.userData.owner===id)
    const items=chosen.length?chosen:visible
    const box=new T.Box3()
    for(const o of items)box.expandByObject(o,true)
    if(box.isEmpty())return
    // Compute the distance needed by the actual vertices at this camera
    // angle, keeping room for the floating toolbars at top and bottom.
    const center=box.getCenter(new T.Vector3()),p=new T.Vector3()
    const inv=this.camera.quaternion.clone().invert()
    const aspect=this.w/this.h,k=this.plan?0:Math.tan(21.5*deg)*aspect
    let span=4
    for(const o of items)o.traverse(m=>{
      if(!(m instanceof T.Mesh))return
      const pos=m.geometry.attributes.position
      for(let i=0;i<pos.count;i++){
        p.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld).sub(center).applyQuaternion(inv)
        span=Math.max(span,2*(Math.max(Math.abs(p.x)/.86,Math.abs(p.y)*aspect/.70)+k*p.z))
      }
    })
    this.frame(xyz(center),span)
  }
  eye(feet:XYZ,dir:XZ,look=-.18){
    const eye=new T.Vector3(feet[0],feet[1]+1.6,feet[2])
    this.camera=new T.PerspectiveCamera(69,this.w/this.h,.025,800)
    this.camera.position.copy(eye)
    this.camera.lookAt(eye.clone().add(new T.Vector3(dir[0],look,dir[1])))
    this.draw()
  }
  project(p:XYZ):Screen{
    const v=new T.Vector3(...p).project(this.camera)
    return [(1+v.x)*this.w/2,(1-v.y)*this.h/2]
  }
  cast(p:Screen){return ray(this.camera,p,this.w,this.h)}
  pick(p:Screen){return this.cast(p).intersectObject(this.objects,true)[0]}
  trace(ink:Screen[],y?:number){
    const points:XZ[]=[],scale:number[]=[]
    for(const p of ink){
      const cast=this.cast(p)
      const hit=y===undefined?cast.intersectObject(this.floor)[0]?.point:undefined
      check(y!==undefined||hit,'画到了地图外，请缩小范围。')
      const plane=new T.Plane(up,-(y??hit!.y))
      const q=horizontal(onPlane(cast,plane))
      points.push(q)
      const step=(dx:number,dy:number)=>dist(q,horizontal(onPlane(this.cast([p[0]+dx,p[1]+dy]),plane)))
      scale.push(Math.sqrt(step(1,0)*step(0,1)))
    }
    return {points,pixelM:scale.sort((a,b)=>a-b)[Math.floor(scale.length/2)]}
  }
  // Read the visible wall triangle. Do not project a lintel stroke through
  // the facade to the ground behind it. A top face is valid in plan view.
  slash(ink:Screen[],ids:Set<string>){
    for(const p of [ink[0],ink.at(-1)!,ink[Math.floor(ink.length/2)]]){
      const hit=this.pick(p)
      if(!hit?.face||!ids.has(hit.object.userData.id))continue
      const normal=hit.face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld))
      const plane=new T.Plane().setFromNormalAndCoplanarPoint(normal,hit.point)
      const at=(q:Screen)=>horizontal(onPlane(this.cast(q),plane))
      return {a:at(ink[0]),b:at(ink.at(-1)!),id:hit.object.userData.id as string}
    }
    throw Error('请在选中墙面横划，起点或终点要碰到墙。')
  }
}
