import * as T from 'three'
import { dist, mid, rotate, segmentT, type Obstacle, type Compiled, type XYZ, type XZ } from '../../sdk/index.js'
import type { SceneView } from '../../renderer/set.js'
import type { Pins, Result, ViewMode } from './probe.js'

const teal=0x9abca9, orange=0xe4bd7f, danger=0xf29c70, violet=0xc0b2ce
const vec=(xyz:XYZ)=>new T.Vector3(...xyz)
const basic=(color:number)=>new T.MeshBasicMaterial({color,toneMapped:false})

export function clearLayer(layer:T.Group){
  const gs=new Set<T.BufferGeometry>(),ms=new Set<T.Material>()
  layer.traverse(obj=>{
    if(obj instanceof T.Mesh||obj instanceof T.Line){
      if(!obj.userData.borrowedGeometry)gs.add(obj.geometry)
      for(const m of Array.isArray(obj.material)?obj.material:[obj.material])ms.add(m)
    }
  })
  layer.clear()
  for(const g of gs)g.dispose()
  for(const m of ms)m.dispose()
}

function ring(at:XYZ,r:number,width:number,color:number){
  const m=new T.Mesh(new T.RingGeometry(r-width,r,48),basic(color))
  m.rotation.x=-Math.PI/2
  m.position.fromArray(at)
  m.position.y+=.055
  return m
}
function pole(base:XYZ,radius:number,height:number,color:number){
  const p=new T.Mesh(new T.CylinderGeometry(radius,radius,height,12),basic(color))
  p.position.fromArray(base)
  p.position.y+=height/2
  return p
}
function goal(at:XYZ){
  const root=new T.Group()
  root.add(ring(at,.22,.024,orange),pole(at,.012,.32,orange))
  const mark=new T.Mesh(new T.OctahedronGeometry(.12),new T.MeshStandardMaterial({
    color:orange,emissive:0x54412a,roughness:.48,metalness:.35,
  }))
  mark.scale.y=1.48;mark.position.fromArray(at);mark.position.y+=.44
  root.add(mark)
  return root
}

/** A narrow ribbon follows the measured three-dimensional samples. */
function strip(points:XYZ[],width:number,color:number,offset=.035,dashed=false){
  const vertices:number[]=[],triangles:number[]=[]
  let index=0,travel=0
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i]
    const dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz)
    if(length<1e-5)continue
    const ox=dz/length*width/2,oz=-dx/length*width/2
    function band(from:number,to:number){
      if(to-from<1e-6)return
      for(const k of [from/length,to/length]){
        const x=a[0]+dx*k,y=a[1]+(b[1]-a[1])*k+offset,z=a[2]+dz*k
        vertices.push(x-ox,y,z-oz,x+ox,y,z+oz)
      }
      triangles.push(index,index+1,index+3,index,index+3,index+2)
      index+=4
    }
    if(dashed){
      for(let i=Math.floor(travel/.62);i*.62<travel+length;i++){
        const begin=i*.62-travel
        band(Math.max(0,begin),Math.min(length,begin+.36))
      }
    }else{
      band(0,length)
    }
    travel+=length
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  g.setIndex(triangles)
  const m=basic(color);m.side=T.DoubleSide
  m.polygonOffset=true;m.polygonOffsetFactor=-1
  return new T.Mesh(g,m)
}

function hull(o:Obstacle,color:number,opacity:number,fill=0){
  const geometry=o.round?new T.CylinderGeometry(o.half[0],o.half[0],o.high-o.low,40):
    new T.BoxGeometry(2*o.half[0],o.high-o.low,2*o.half[1])
  const assembly=new T.Group()
  assembly.position.set(o.center[0],(o.high+o.low)/2,o.center[1])
  assembly.rotation.y=o.yaw*Math.PI/180
  const edges=new T.EdgesGeometry(geometry,28)
  if(fill){
    const material=new T.MeshBasicMaterial({color,transparent:true,opacity:fill,
      depthWrite:false,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-1})
    assembly.add(new T.Mesh(geometry,material))
    // A second, understated stroke reveals portions of the true boundary
    // that sit inside the irregular rendered model.
    const hidden=new T.LineDashedMaterial({color,transparent:true,opacity:.28,toneMapped:false,
      depthWrite:false,depthFunc:T.GreaterDepth,dashSize:.075,gapSize:.085})
    assembly.add(new T.LineSegments(edges,hidden).computeLineDistances())
  }else geometry.dispose()
  const lines=new T.LineSegments(edges,new T.LineBasicMaterial({color,transparent:true,opacity,
    depthWrite:false,toneMapped:false}))
  assembly.add(lines)
  return assembly
}

/** Overlay only nearby collision boundaries. The underlying meshes,
 * lighting, camera and occlusion come from the unmodified beauty scene. */
export function collisionLayer(view:SceneView,pins:Pins,selected?:string){
  const {site}=view,layer=new T.Group(),[a,b]=pins
  for(const o of site.obstacles){
    const point=a&&b?mid(a,b,segmentT(o.center,a,b)):a
    if(o.id===selected)layer.add(hull(o,danger,.98,.055))
    else if(point&&dist(o.center,point)-Math.hypot(...o.half)<1.1)
      layer.add(hull(o,0xaa967e,.24))
  }
  for(const {node} of view.parts){
    if(node.id!==selected||node.body.kind!=='path')continue
    const use=node.body.use
    if(['wall','fence','rail'].includes(use)){
      const r=site.ground.roads.get(node.id)!
      // Only the footprint is defined for a navigation barrier.
      for(const sign of [-1,1]){
        const points=r.curve.points.map(([x,z],i,all):XYZ=>{
          const q=all[Math.min(i+1,all.length-1)],p=all[Math.max(i-1,0)]
          const dx=q[0]-p[0],dz=q[1]-p[1],k=sign*r.width/(2*(Math.hypot(dx,dz)||1))
          const at:XZ=[x+dz*k,z-dx*k]
          return [at[0],site.ground.height(at),at[1]]
        })
        layer.add(strip(points,.024,danger))
      }
    }
  }
  return layer
}

/** Project the measured actor centre to the struck proxy's nearest boundary. */
export function contactPoint(site:Compiled,at:XYZ,id?:string){
  let distance=Infinity,out=vec(at)
  for(const o of site.obstacles){
    if(o.id!==id)continue
    const [x,z]=rotate([at[0]-o.center[0],at[2]-o.center[1]],-o.yaw)
    let local:XZ
    if(o.round){
      const k=o.half[0]/(Math.hypot(x,z)||1)
      local=[x*k,z*k]
    }else{
      local=[T.MathUtils.clamp(x,-o.half[0],o.half[0]),T.MathUtils.clamp(z,-o.half[1],o.half[1])]
      if(local[0]===x&&local[1]===z){
        const side=o.half[0]-Math.abs(x)<o.half[1]-Math.abs(z)?0:1
        local[side]=o.half[side]*(Math.sign(local[side])||1)
      }
    }
    const cost=Math.hypot(x-local[0],z-local[1])
    if(cost>=distance)continue
    const [dx,dz]=rotate(local,o.yaw)
    distance=cost;out=new T.Vector3(o.center[0]+dx,T.MathUtils.clamp(at[1]+.07,o.low,o.high),o.center[1]+dz)
  }
  return out
}

export function footArc(radius:number){
  const pts:T.Vector3[]=[]
  for(let j=0;j<4;j++)for(let i=0;i<8;i++){
    for(const a of [i,i+1]){
      const theta=j*Math.PI/2+(a/8-.5)*.74
      pts.push(new T.Vector3(radius*Math.cos(theta),radius*Math.sin(theta),.02))
    }
  }
  return new T.LineSegments(new T.BufferGeometry().setFromPoints(pts),
    new T.LineBasicMaterial({color:teal,transparent:true,opacity:.92,toneMapped:false,depthWrite:false}))
}

export function footPosition(site:Compiled,[x,z]:XZ):XYZ {
  return [x,site.ground.floor([x,z],site.ground.height([x,z])),z]
}

export function activeRoute(result:Result|undefined,mode:ViewMode){
  const routes=result?.report.routes
  const row=routes?.[mode==='share'?2:0]
  return {row,journey:mode==='rear'?row?.flank:row?.journey}
}

export function routeLayer(site:Compiled,pins:Pins,result:Result|undefined,mode:ViewMode,showRoute:boolean,showHit:boolean,original?:Obstacle){
  const layer=new T.Group()
  const {row,journey}=activeRoute(result,mode)
  const [start,destination,resource]=pins
  if(start)layer.add(ring(footPosition(site,start),.19,.022,teal))
  if(destination)layer.add(goal(footPosition(site,destination)))
  if(mode==='share'&&resource){
    const at=footPosition(site,resource)
    const jewel=new T.Mesh(new T.OctahedronGeometry(.35),basic(violet))
    jewel.position.fromArray(at);jewel.position.y+=.65
    layer.add(jewel,ring(at,.46,.06,violet))
  }
  if(journey&&showRoute){
    const alongRoads=result?.rules.traversal?.mode==='paths'
    layer.add(strip(journey.points,alongRoads?.085:.038,mode==='rear'?violet:teal,.04,true))
  }
  const second=mode==='share'&&result?.report.routes[3]?.journey
  if(second)layer.add(strip(second.points,.038,orange,.045,true))
  const failure=row?.directFailure
  if(row&&failure&&showHit){
    const hit=contactPoint(site,failure.at,failure.blocker)
    const heading=vec(row.end).sub(vec(row.start)).setY(0).normalize()
    // Two small strokes run across the walking direction at the contact.
    const across=new T.Vector3(-heading.z,0,heading.x).multiplyScalar(.13)
    for(const d of [.045,.10]){
      const at=hit.clone().addScaledVector(heading,-d)
      layer.add(strip([at.clone().sub(across).toArray(),at.clone().add(across).toArray()],.023,danger,.016))
    }
  }
  if(original)layer.add(hull(original,orange,.55))
  return layer
}
