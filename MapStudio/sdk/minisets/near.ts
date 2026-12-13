import {compile,walker,type Compiled} from '../compiler.js'
import {doorPoint} from '../entrances.js'
import {dist,edgeDistance,horizontal,inside,rotate,worldXZ} from '../geometry.js'
import {crosses,type Footprint} from '../layout.js'
import type {XZ} from '../model.js'
import {Session} from '../session.js'
import {kerbHalfWidth} from '../streets.js'
import {entrySlabs,opening} from '../structure.js'
import {stage,support,volume} from './checks.js'
import {prepare,type GroundMode} from './place.js'
import {requireThat,type Plan} from './site.js'

export type NearbyOptions={
  /** Maximum horizontal displacement in metres, default 8, at most 16. */
  radius?:number
  yaw?:number
  mode?:GroundMode
  verified?:ReadonlySet<string>
  manifest?:unknown
  signal?:AbortSignal
  previous?:Plan
}
export type NearbyResult={at:XZ,plan:Plan,distance:number,attempts:number}

// A finite set, ordered by actual XZ distance. The central quarter gets
// double resolution. Each offset and its X/Z reflections occur exactly once.
const offsets=(()=>{
  const grid:{dx:number,dz:number,d:number}[]=[]
  for(let x=-32;x<=32;x++)for(let z=-32;z<=32;z++){
    const d=Math.hypot(x,z)
    if(d>32||d>8&&(x%2||z%2))continue
    grid.push({dx:x/32,dz:z/32,d:d/32})
  }
  return grid.sort((a,b)=>a.d-b.d)
})()

/** Discard far objects once. The search is deliberately for open ground,
 * so we also reserve the space under overhangs and inside buildings. */
function clearance(site:Compiled,card:Compiled,origin:XZ,radius:number,yaw:number){
  const pieces=card.objects.filter(n=>n.body.kind!=='light').map(n=>{
    const box=volume(card,n)
    return {offset:rotate(box.center,yaw),half:box.half,yaw:box.yaw+yaw,r:Math.hypot(...box.half)}
  }).sort((a,b)=>b.r-a.r)
  const reach=radius+Math.max(...pieces.map(p=>Math.hypot(...p.offset)+p.r))
  const occupied:Footprint[]=[]
  function reserve(box:Footprint){
    if(dist(box.center,origin)<=reach+Math.hypot(...box.half))occupied.push(box)
  }
  for(const n of site.objects){
    const b=n.body
    if(b.kind==='prop'||b.kind==='shape')reserve(volume(site,n))
    if(b.kind!=='building')continue
    const [sx,,sz]=n.scale,yaw=n.rotation[1]
    for(const s of entrySlabs(b)){
      reserve({center:worldXZ(n,[0,s.z]),half:[s.width*sx/2,s.depth*sz/2],yaw,entry:0})
    }
    if(b.entry==='closed')continue
    // Allow the walker's centre to turn one diameter beyond the last
    // tread. Walking expands both local box axes by its radius, so a
    // differently rotated object needs the diagonal of that extra margin.
    const margin=Math.SQRT2*walker.radius
    const width=Math.max(walker.radius,opening(b).clear*sx/2)+margin
    for(const side of ['front','back'] as const){
      if(side==='back'&&b.entry!=='through')continue
      const center=doorPoint(n,side)
      reserve({center,half:[width,2*walker.radius+margin],yaw,entry:0})
    }
  }
  const routes=[...site.ground.roads.values()].filter(r=>r.node.visible)
    .map(r=>({curve:r.curve,margin:Math.max(Math.SQRT2*walker.radius,r.width/2+(r.route.border?kerbHalfWidth:0))}))
    .filter(r=>r.curve.nearest(origin).distance<=reach+r.margin)
  const masks=site.ground.masks.filter(m=>m.patch.mode==='protect')
  const edge=site.world.terrain.span/2
  return (at:XZ)=>{
    for(const part of pieces){
      const center:XZ=[at[0]+part.offset[0],at[1]+part.offset[1]]
      if(Math.max(Math.abs(center[0]),Math.abs(center[1]))>edge)return false
      const box={center,yaw:part.yaw,half:part.half,entry:0}
      if(occupied.some(o=>crosses(o,box)))return false
      if(routes.some(r=>r.curve.nearest(center).distance<part.r+r.margin))return false
      if(masks.some(m=>inside(center,m.points)||edgeDistance(center,m.points)<=part.r))return false
    }
    return true
  }
}

/** Opt-in search, never a fallback in placeCard. No geometry, orientation,
 * support mode or host history is changed. Only the nearest passing sample
 * is returned. Stage the returned Plan on the host Session for human review. */
export async function findNearby(site:Compiled,input:unknown,at:XZ,options:NearbyOptions={}):Promise<NearbyResult>{
  const {radius=8,yaw=0,mode='rigid',verified=new Set<string>(),manifest,signal,previous}=options
  signal?.throwIfAborted()
  requireThat(Number.isFinite(radius)&&radius>0&&radius<=16,'请在 16 米以内找空地。')
  requireThat(at.length===2&&at.every(Number.isFinite),'请先在地面点一下。')
  const origin:XZ=[...at]
  const {card,build}=prepare(site,input,yaw,verified,previous,mode)
  // Let the caller display/cancel the search before scanning a large world.
  await new Promise<void>(resolve=>setTimeout(resolve,0))
  signal?.throwIfAborted()
  const local=compile(card),clear=clearance(site,local,origin,radius,yaw)
  let attempts=0,finalists=0,probe:Session|undefined
  let slice=performance.now()
  for(const {dx,dz,d} of offsets){
    if(performance.now()-slice>=8){
      await new Promise<void>(resolve=>setTimeout(resolve,0))
      slice=performance.now()
    }
    signal?.throwIfAborted()
    attempts++
    const point:XZ=[origin[0]+dx*radius,origin[1]+dz*radius]
    if(!clear(point))continue
    // Screen the actual transformed feet with the very same nine probes
    // used in stage. A failed slope must not recompile the entire project.
    let plan:Plan
    try{plan=build(point,n=>support(site,n,volume(local,n)))}
    catch(e){
      if(!(e instanceof Error)||e.constructor!==Error)throw e
      continue
    }
    requireThat(plan.assembly===JSON.stringify(manifest),'拼装记录已变化，请重新预览。')
    probe??=new Session(site.world)
    try{
      const review=stage(probe,{...plan,base:probe.world},manifest)
      probe.discard(review.id)
    }catch(e){
      if(!(e instanceof Error)||e.constructor!==Error||probe.preview)throw e
      // Bounded retries for additional constraints such as changes to
      // dispersed plants and passage clearance in a separate assembly.
      if(++finalists>=8)throw Error('附近的落点会影响现有布置。'+e.message)
      continue
    }
    signal?.throwIfAborted()
    const distance=d*radius
    plan.notes.unshift('离点选位置 '+distance.toFixed(2)+' 米')
    return {at:point,plan,distance,attempts}
  }
  throw Error('在附近 '+radius+' 米内没找到能放稳又留出通道的位置。试试转个方向或换个落点。')
}
