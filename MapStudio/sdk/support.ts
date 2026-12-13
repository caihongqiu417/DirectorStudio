import type { PropBounds, XZ, XYZ } from './model.js'
import { dist, horizontal, rotate, v3 } from './geometry.js'
import { overlaps, type Compiled } from './compiler.js'
import { crosses } from './layout.js'

export interface Contact {point:XYZ,id?:string,normal?:XYZ}
export type PlacementSize={radius:number,height:number,bounds?:readonly PropBounds[],variant?:number,yaw?:number}
export type Support={point:XYZ,shift:number,id?:string}

/** An upright asset rests on a support, never at a wall's pick height.
 * A host may supply exact triangle heights for tabletops and stairs. When
 * absent, use the SDK floor and compiled collision volumes. */
export function settle(site:Compiled,hit:Contact,size:PlacementSize,
  top?:(p:XZ,ceiling:number)=>Contact|undefined):Support {
  const {radius,height}=size
  if(!(radius>0&&height>0&&Number.isFinite(radius+height)))throw Error('物件尺寸无效。')
  const center=horizontal(hit.point)
  // New objects are upright, yaw in degrees around +Y. Only their outline needs to
  // fit between neighbours. Keep the nominal base for searching and support
  // probes so a protruding handle need not have ground below it.
  const box=size.bounds?.length?size.bounds[(size.variant??0)%size.bounds.length]:undefined
  const half:XZ=box?[box.width*height/2,box.depth*height/2]:[radius,radius]
  const yaw=size.yaw??0
  if(!Number.isFinite(yaw))throw Error('物件朝向无效。')
  const [x1,z1]=rotate(half,yaw),[x2,z2]=rotate([half[0],-half[1]],yaw)
  const extent=[Math.max(Math.abs(x1),Math.abs(x2)),Math.max(Math.abs(z1),Math.abs(z2))]
  const [nx,,nz]=hit.normal??[0,1,0],angle=Math.atan2(nz,nx)
  const level=hit.point[1]
  const margin=.025 // metres, allow small height differences on one surface
  const maxRise=level+margin
  const slopeLimit=Math.cos(Math.PI/6)
  const offsets=Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)])
  function tryAt(p:XZ):Support|undefined{
    if(p.some((v,i)=>Math.abs(v)+extent[i]>site.world.terrain.span/2))return
    const floor=site.ground.floor(p,level,margin)
    const measured=top?.(p,maxRise)
    if(measured&&measured.normal&&measured.normal[1]<slopeLimit)return
    const y=measured?.point[1]??floor
    const water=site.ground.waterAt(p)
    if(y>maxRise||water!==null&&y<water||y+margin<floor)return
    // A snap is designed to touch. A few floating-point ulps at a rotated
    // edge must not trigger a search half a radius away.
    const contactTolerance=1e-8
    const candidate={center:p,half:half.map(v=>Math.max(0,v-contactTolerance)) as XZ,yaw,entry:0}
    if(site.obstacles.some(o=>{
      if(o.high<=y+margin||o.low>=y+height)return false
      if(o.id===measured?.id&&site.byId.get(o.id)?.body.kind==='prop')return false
      if(!box)return overlaps(o,p,Math.max(0,radius-contactTolerance))
      if(!o.round)return crosses(candidate,{...o,entry:0})
      const [u,v]=rotate([o.center[0]-p[0],o.center[1]-p[1]],-yaw)
      const dx=Math.max(0,Math.abs(u)-half[0])
      const dz=Math.max(0,Math.abs(v)-half[1])
      return Math.hypot(dx,dz)<o.half[0]-contactTolerance
    }))return
    for(const [dx,dz] of offsets){
      const [u,v]=rotate([dx*Math.min(radius,half[0])*.68,dz*Math.min(radius,half[1])*.68],yaw)
      const q:XZ=[p[0]+u,p[1]+v]
      const neighbor=top?.(q,y+height)
      const h=neighbor?.point[1]??site.ground.floor(q,y,margin)
      if(Math.abs(h-y)>Math.max(margin,radius*.14))return
    }
    return {point:v3(p,y),shift:dist(center,p),...(measured?.id?{id:measured.id}:{})}
  }
  const direct=tryAt(center)
  if(direct)return direct
  // Search at most four radii. Order candidates by distance, then angular
  // deviation from the outward normal. Never teleport to the far side.
  for(let step=1;step<=8;step++){
    const distance=radius*step/2
    const count=Math.ceil(2*Math.PI*step)
    for(let i=0;i<count;i++){
      const d=Math.ceil(i/2)*(i%2?-1:1)*2*Math.PI/count
      if(Math.hypot(nx,nz)>.5&&Math.cos(d)<0)continue
      const candidate=tryAt([center[0]+distance*Math.cos(angle+d),center[1]+distance*Math.sin(angle+d)])
      if(candidate)return candidate
    }
  }
  throw Error('这里放不稳，请在旁边找一块更平整的空地。')
}
