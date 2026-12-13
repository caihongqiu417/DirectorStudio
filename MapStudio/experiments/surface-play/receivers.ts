import * as T from 'three'
import { unpack,type SurfaceFrame } from '../../renderer/surfaces.js'
import type { SceneView } from '../../renderer/set.js'
import { type Face, metres, ppm, side } from './layers.js'

const V=T.Vector3
const terrainKey='@land'
type Part={mesh:T.Mesh,owner:string|null,geometry:string}
export type Hit={part:Part,point:T.Vector3,normal:T.Vector3,back:boolean}
export type TileGeometry={pos:number[],uv:number[],heights:Float32Array}

/** Stable after a node moves or rotates. Refuse changed topology, even if
 * the old material name still exists. Never use Three's runtime UUID. */
function signature(mesh:T.Mesh){
  const g=mesh.geometry
  let a=2166136261,b=0x9e3779b9
  for(const attr of [g.attributes.position,g.index]){
    if(!attr)continue
    const data=attr.array
    for(const byte of new Uint8Array(data.buffer,data.byteOffset,data.byteLength)){
      a=Math.imul(a^byte,16777619)
      b=Math.imul(b+byte,0x5bd1e995)^(b>>>13)
    }
  }
  return [g.attributes.position.count,a>>>0,b>>>0].join('-')
}
export class Receivers {
  parts=new Map<string,Part[]>()
  private ray=new T.Raycaster()
  constructor(readonly view:SceneView){
    this.ray.firstHitOnly=true
    const span=view.site.world.terrain.span
    this.parts.set(terrainKey,[{mesh:view.land.mesh,owner:null,geometry:'heightfield-'+span}])
    for(const {node,root} of view.parts){
      if(node.body.kind!=='building'&&node.body.kind!=='shape'&&node.body.kind!=='path')continue
      const parts:Part[]=[]
      root.traverseVisible(mesh=>{
        if(mesh instanceof T.Mesh&&!(mesh instanceof T.InstancedMesh)&&mesh.material instanceof T.MeshStandardMaterial&&!mesh.userData.water)
          parts.push({mesh,geometry:signature(mesh),owner:node.id})
      })
      this.parts.set(node.id,parts)
    }
  }
  find(f:Face){
    const parts=this.parts.get(f.owner??terrainKey)?.filter(p=>p.geometry===f.geometry)
    if(parts?.length!==1)return
    return parts[0]
  }
  writable(f:Face){
    const p=this.find(f)
    if(!p)return false
    if(f.owner===null)return true
    const node=this.view.site.byId.get(f.owner)
    return !!node&&!node.locked&&!this.view.site.world.nodes.some(n=>n.id===node.sourceId&&n.locked)
  }
  hit(camera:T.Camera,u:number,v:number,frame?:SurfaceFrame):Hit|undefined{
    if(u<0||v<0||u>=1||v>=1)return
    let parts:Part[]
    if(frame){
      // ID/depth pass includes cutouts and props; never ray through them.
      const i=(Math.floor(v*frame.height)*frame.width+Math.floor(u*frame.width))*4
      const key=unpack(frame.id,i)
      if(key!==1&&!frame.keys[key])return
      parts=this.parts.get(key===1?terrainKey:frame.keys[key]!)??[]
      u=(Math.floor(u*frame.width)+.5)/frame.width
      v=(Math.floor(v*frame.height)+.5)/frame.height
    }else parts=[...this.parts.values()].flat()
    this.ray.setFromCamera(new T.Vector2(u*2-1,1-v*2),camera)
    const first=this.ray.intersectObjects(parts.map(p=>p.mesh),false)[0]
    if(!first?.face)return
    const part=parts.find(p=>p.mesh===first.object)!
    if(!part.owner&&Math.max(Math.abs(first.point.x),Math.abs(first.point.z))>this.view.site.world.terrain.span/2)return
    const normal=first.face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(part.mesh.matrixWorld))
    const back=normal.dot(this.ray.ray.direction)>0
    return {part,point:first.point,normal:back?normal.negate():normal,back}
  }
}

function scaledLocal(mesh:T.Mesh,scale:T.Vector3){
  return new T.Matrix4().makeScale(scale.x,scale.y,scale.z).multiply(mesh.matrixWorld.clone().invert())
}
function round(v:number){return Math.round(v*1e6)/1e6}
export function faceAt(hit:Hit):Face{
  const {owner,geometry,mesh}=hit.part
  const scale=mesh.getWorldScale(new V())
  const local=scaledLocal(mesh,scale)
  const normal=owner===null?new V(0,1,0):hit.normal.clone().transformDirection(local)
  const offset=owner===null?0:round(normal.dot(hit.point.clone().applyMatrix4(local)))
  return {owner,geometry,scale:scale.toArray(),normal:normal.set(round(normal.x),round(normal.y),round(normal.z)).toArray(),offset,back:hit.back}
}

/** Two tangents define local metres without inheriting overlapping or
 * mirrored albedo UVs. Only the height field is non-planar. */
export class Chart {
  readonly worldToChart:T.Matrix4
  readonly chartToWorld:T.Matrix4
  private localToChart:T.Matrix4
  constructor(readonly face:Face,readonly part:Part,private span:number){
    const n=new V(...face.normal).normalize()
    const helper=Math.abs(n.y)>.98?new V(0,0,-1):new V(0,1,0)
    const u=helper.cross(n).normalize(),v=n.clone().cross(u)
    const basis=new T.Matrix4().makeBasis(u,v,n).setPosition(n.clone().multiplyScalar(face.offset)).invert()
    this.localToChart=basis.multiply(new T.Matrix4().makeScale(...face.scale))
    this.worldToChart=this.localToChart.clone().multiply(part.mesh.matrixWorld.clone().invert())
    this.chartToWorld=this.worldToChart.clone().invert()
  }
  point(hit:Hit){
    if(hit.part.mesh!==this.part.mesh||hit.back!==this.face.back)return
    const p=hit.point.clone().applyMatrix4(this.worldToChart)
    if(this.face.owner!==null&&(Math.abs(p.z)>.00025||
      hit.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(this.worldToChart)).z<.999999))return
    return new T.Vector2(p.x,p.y)
  }
  tile(tx:number,ty:number):TileGeometry{
    const g=this.part.mesh.geometry,src=g.attributes.position,idx=g.index
    const pos:number[]=[],uv:number[]=[],heights=new Float32Array(side*side).fill(NaN)
    const a=new V(),b=new V(),c=new V(),e=new V(),f=new V()
    const vertex=(v:T.Vector3,j:number)=>v.fromBufferAttribute(src,idx?idx.getX(j):j).applyMatrix4(this.localToChart)
    const left=tx*metres,bottom=ty*metres,land=this.face.owner===null
    const order=this.face.back?[0,2,1]:[0,1,2]
    for(let i=0;i<(idx?.count??src.count);i+=3){
      vertex(a,i);vertex(b,i+order[1]);vertex(c,i+order[2])
      if(Math.max(a.x,b.x,c.x)<left||Math.min(a.x,b.x,c.x)>left+metres||
        Math.max(a.y,b.y,c.y)<bottom||Math.min(a.y,b.y,c.y)>bottom+metres)continue
      if(!land&&Math.max(Math.abs(a.z),Math.abs(b.z),Math.abs(c.z))>.00025)continue
      const n=e.subVectors(b,a).cross(f.subVectors(c,a))
      if(n.z<=0||!land&&n.normalize().z<.999999)continue
      // Keep original vertices in the viewport so the depth transform is
      // identical. World-space clipping is only used for GLB publication.
      for(const [k,v] of [a,b,c].entries()){
        const j=idx?idx.getX(i+order[k]):i+order[k]
        pos.push(src.getX(j),src.getY(j),src.getZ(j))
        uv.push(v.x/metres-tx,v.y/metres-ty)
        v.x=(v.x-left)*ppm;v.y=(v.y-bottom)*ppm
      }
      // Barycentric texel heights also reject holes, cut edges and sky.
      const x0=Math.max(0,Math.floor(Math.min(a.x,b.x,c.x))),x1=Math.min(side,Math.ceil(Math.max(a.x,b.x,c.x)))
      const y0=Math.max(0,Math.floor(Math.min(a.y,b.y,c.y))),y1=Math.min(side,Math.ceil(Math.max(a.y,b.y,c.y)))
      const det=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
      if(det<=0)continue
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
        const u=((x+.5-a.x)*(c.y-a.y)-(y+.5-a.y)*(c.x-a.x))/det
        const v=((y+.5-a.y)*(b.x-a.x)-(x+.5-a.x)*(b.y-a.y))/det
        if(u< -1e-6||v< -1e-6||u+v>1.000001)continue
        if(land&&Math.max(Math.abs(left+(x+.5)/ppm),Math.abs(bottom+(y+.5)/ppm))>this.span*.5)continue
        heights[y*side+x]=a.z+u*(b.z-a.z)+v*(c.z-a.z)
      }
    }
    return {pos,uv,heights}
  }
}

/** Compare each covered texel to the actual first visible sample, even
 * when the pointer centre never touches the occluder. Intersect the pixel
 * centre with the tangent plane to avoid slanted-wall half-pixel errors. */
export function visibility(frame:SurfaceFrame,chart:Chart){
  const toView=new T.Matrix4().fromArray(frame.cameraToWorld).invert().multiply(chart.chartToWorld)
  const p=new T.Matrix4().fromArray(frame.projection),inv=p.clone().invert()
  const normal=new V(0,0,1).applyNormalMatrix(new T.Matrix3().getNormalMatrix(toView))
  const id=chart.face.owner===null?1:frame.keys.indexOf(chart.face.owner)
  const v=new V(),q=new V(),actual=new V(),n=new V()
  const {width:w,height:h}=frame
  return (x:number,y:number,z:number)=>{
    v.set(x,y,z).applyMatrix4(toView)
    q.copy(v).applyMatrix4(p)
    const px=Math.floor((q.x+1)*w/2),py=Math.floor((1-q.y)*h/2)
    if(px<0||py<0||px>=w||py>=h||q.z< -1||q.z>1)return false
    const i=4*(py*w+px)
    if(unpack(frame.id,i)!==id)return false
    const depth=unpack(frame.depth,i)*.001
    if(!depth)return false
    actual.set(0,0,-depth).applyMatrix4(p)
    actual.set(2*(px+.5)/w-1,1-2*(py+.5)/h,actual.z).applyMatrix4(inv)
    n.fromArray(frame.normal,i).multiplyScalar(2/255).subScalar(1).normalize()
    const delta=actual.sub(v)
    if(chart.face.owner!==null)return n.dot(normal)>.995 && Math.abs(delta.dot(normal))<.0016
    // Terrain normals are smoothed. The terrain is single-valued in XZ.
    return Math.abs(delta.dot(n))<.0016+.55*delta.length()&&delta.length()<.003+8*depth/(h*p.elements[5])
  }
}
