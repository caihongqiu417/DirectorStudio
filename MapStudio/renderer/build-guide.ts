import {DoubleSide,DynamicDrawUsage,Group,Mesh,MeshBasicMaterial,PlaneGeometry} from 'three'
import {LineSegments2} from 'three/addons/lines/LineSegments2.js'
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js'
import {LineMaterial} from 'three/addons/lines/LineMaterial.js'
import type {XYZ} from '../sdk/model.js'

export type BuildGuideData={
  origin:XYZ
  yaw:number
  width:number
  depth:number
  low:number
  high:number
  guide?:{a:XYZ,b:XYZ}
  blocked?:boolean
}

const mint=0x80f5d0,amber=0xffcf84,coral=0xff826f,ink=0x102b2c
const overlay={transparent:true,toneMapped:false,depthTest:false,depthWrite:false,fog:false}
const noPick=()=>{}
const rim=[
  -.5,0,-.5, .5,0,-.5,  .5,0,-.5, .5,0,.5,
   .5,0, .5,-.5,0, .5, -.5,0, .5,-.5,0,-.5,
]
const cage=rim.map((v,i)=>i%3===1?1:v)
for(const x of [-.5,.5])for(const z of [-.5,.5])cage.push(x,0,z,x,1,z)

// Use pixel widths even for very small props and the orthographic map. The
// existing WebGL renderer supplies viewport size to LineSegments2 on draw.
function lines(name:string,coords:number[]|Float32Array,width:number,color:number,opacity:number,order:number){
  const geometry=new LineSegmentsGeometry().setPositions(coords)
  const material=new LineMaterial({...overlay,linewidth:width,color,opacity})
  const object=new LineSegments2(geometry,material)
  object.name=name
  object.renderOrder=order
  object.raycast=noPick
  return object
}
function dynamic(name:string,count:number,width:number,color:number,opacity:number,order:number){
  const coordinates=new Float32Array(6*count)
  const object=lines(name,coordinates,width,color,opacity,order)
  const start=object.geometry.attributes.instanceStart
  if('data' in start)start.data.setUsage(DynamicDrawUsage)
  return {object,coordinates,commit(){
    start.needsUpdate=true
    object.geometry.computeBoundingBox()
    object.geometry.computeBoundingSphere()
  }}
}
type Segments=ReturnType<typeof dynamic>

// Equal-length corner marks in metres, even on long narrow walls.
function brackets(target:Segments,w:number,d:number){
  const length=Math.min(w,d)*.19
  let k=0
  for(let i=0;i<4;i++){
    const x=i&1?1:-1,z=i&2?1:-1
    const u=x*w/2,v=z*d/2
    const p=target.coordinates
    p[k++]=u;p[k++]=0;p[k++]=v;p[k++]=u-x*length;p[k++]=0;p[k++]=v
    p[k++]=u;p[k++]=0;p[k++]=v;p[k++]=u;p[k++]=0;p[k++]=v-z*length
  }
  target.commit()
}

/** Attach group to the viewport's overlay. All input coordinates are world
 * metres, except low/high measured from the pivot. No scene edits or timers. */
export class BuildGuide {
  readonly group=new Group()
  private readonly hover=new Group()
  private readonly shade=new Mesh(new PlaneGeometry(1,1),new MeshBasicMaterial({
    ...overlay,side:DoubleSide,opacity:.09,color:mint,forceSinglePass:true,
  }))
  private readonly shadow=lines('footprint-shadow',rim,3.5,ink,.56,1)
  private readonly footprint=lines('footprint',rim,1.4,mint,.94,2)
  private readonly volume=lines('height',cage,1.1,mint,.47,3)
  private readonly corners=dynamic('corners',8,3.1,mint,1,4)
  private readonly invalid=lines('blocked',[-.5,0,-.5,.5,0,.5, -.5,0,.5,.5,0,-.5],2.2,coral,.95,5)
  private readonly snap=dynamic('snap',3,2,amber,1,6)
  private readonly echo=dynamic('landing',8,3.4,0xb6ffe2,1,7)
  private readonly motion=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  private elapsed=0
  private reduced=false
  private disposed=false

  constructor(){
    this.group.name='build-guide'
    this.hover.name='hover'
    this.shade.name='base'
    this.shade.raycast=noPick
    this.shade.rotation.x=-Math.PI/2
    this.hover.add(this.shade,this.shadow,this.footprint,this.volume,this.corners.object,this.invalid)
    // Snap points are already in world space. Keep the pulse separate too so
    // moving the pointer immediately after a click cannot move its origin.
    this.group.add(this.hover,this.snap.object,this.echo.object)
    this.echo.object.visible=false
    this.hide()
  }

  show({origin,yaw,width:w,depth:d,low,high,guide,blocked=false}:BuildGuideData):void{
    if(this.disposed)return
    if(!origin.every(Number.isFinite)||!Number.isFinite(yaw)||!Number.isFinite(w+d+low+high)||
      w<=0||d<=0||high<low)return this.hide()
    this.group.visible=this.hover.visible=true
    this.hover.position.set(origin[0],origin[1]+low,origin[2])
    this.hover.rotation.y=yaw*Math.PI/180
    const color=blocked?coral:mint
    this.shade.material.color.setHex(color)
    this.shade.scale.set(w,d,1)
    this.footprint.material.color.setHex(color)
    this.shadow.scale.set(w,1,d)
    this.footprint.scale.set(w,1,d)
    this.volume.visible=high>low
    this.volume.scale.set(w,high-low,d)
    this.volume.material.color.setHex(color)
    this.corners.object.material.color.setHex(color)
    brackets(this.corners,w,d)
    this.invalid.visible=blocked
    this.invalid.scale.setScalar(.42*Math.min(w,d))
    this.snap.object.visible=false
    if(guide&&!blocked)this.align(guide.a,guide.b,Math.min(w,d))
  }

  private align(a:XYZ,b:XYZ,size:number){
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2]
    const length=Math.hypot(dx,dy,dz)
    if(!Number.isFinite(length)||length<1e-6)return
    const r=Math.min(length*.14,size*.12)
    const span=Math.hypot(dx,dz)
    const x=span>1e-6?-r*dz/span:r,z=span>1e-6?r*dx/span:0
    const p=this.snap.coordinates
    // A local origin avoids losing precision when the map is far from zero.
    this.snap.object.position.fromArray(a)
    p[3]=dx;p[4]=dy;p[5]=dz
    p[6]=-x;p[8]=-z;p[9]=x;p[11]=z
    p[12]=dx-x;p[13]=dy;p[14]=dz-z
    p[15]=dx+x;p[16]=dy;p[17]=dz+z
    this.snap.commit()
    this.snap.object.visible=true
  }

  hide():void{
    this.hover.visible=false
    this.snap.object.visible=false
    this.group.visible=this.echo.object.visible
  }

  pulse():void{
    if(this.disposed||!this.hover.visible||this.invalid.visible)return
    const mark=this.echo.object
    mark.position.copy(this.hover.position)
    mark.quaternion.copy(this.hover.quaternion)
    mark.scale.setScalar(1)
    mark.material.opacity=.96
    this.echo.coordinates.set(this.corners.coordinates)
    this.echo.commit()
    this.elapsed=0
    this.reduced=!!this.motion?.matches
    mark.visible=true
  }

  update(dt:number):void{
    const mark=this.echo.object
    if(!mark.visible||dt<=0||!Number.isFinite(dt))return
    this.elapsed+=dt
    this.reduced||=!!this.motion?.matches
    const t=Math.min(1,this.elapsed/(this.reduced?.22:.36))
    if(t>=1){
      mark.visible=false
      this.group.visible=this.hover.visible
    }else if(!this.reduced){
      const ease=1-(1-t)**3
      const w=Math.abs(this.echo.coordinates[0]),d=Math.abs(this.echo.coordinates[2])
      const offset=Math.min(w,d)*.12*ease
      mark.scale.set(1+offset/w,1,1+offset/d)
      mark.material.opacity=.96*(1-t*t)
    }
  }

  dispose():void{
    if(this.disposed)return
    this.disposed=true
    this.echo.object.visible=false
    this.hide()
    this.group.removeFromParent()
    this.group.traverse(o=>{
      if(o instanceof Mesh){o.geometry.dispose();o.material.dispose()}
    })
    this.hover.clear()
    this.group.clear()
  }
}
