import type { Building, Node, XZ } from './model.js'
import { worldXZ, localXZ, clamp } from './geometry.js'
import type { Obstacle } from './compiler.js'

/** Authoring dimensions are metres in the unscaled local frame, +Z faces
 * the street. The landing, jambs and lintel belong to one section shared by
 * meshing, traversal, and hosts exporting oriented collision volumes. */
export const landing=.35
export const plinth=.32
const lintelHalfHeight=.065
/** Wall proxy depth, including the front and back frame reveals. */
export const wallDepth=.42

/** Clear width and clearance describe the opening before node scale.
 * Head is the lintel centre above the origin, clearance starts at the landing. */
export function opening(b:Building){
  if(b.frame==='portal'){
    // One centred opening. The two 90 mm posts straddle the nominal span.
    // Keep 0.8 m above the walkable height for the head and the floor above.
    const width=Math.min(b.width/2,8),clearance=b.floorHeight-.8
    return {count:1,width,clear:Math.max(0,width-.09),head:landing+clearance+lintelHalfHeight,lintelHalfHeight,clearance}
  }
  const bays=Math.max(1,Math.min(24,Math.round(b.width/(b.frame==='glass'?1.85:2.35))))
  const count=bays%2===0?bays+1:bays
  const bay=b.width/count
  const width=bay*(b.frame==='glass'?.94:.83)
  const post=clamp(b.width*.028,.12,.26)
  const clear=Math.min(width-.09,bay-Math.max(post+.12,b.frame==='arch'?.63:0))
  const head=plinth+Math.min(b.floorHeight-.34,2.61)
  return {count,width,clear,head,lintelHalfHeight,clearance:head-lintelHalfHeight-landing}
}
export function isDoor(b:Building,side:number,floor:number){
  return floor===0&&(side===0||side===2&&b.entry==='through')
}
export function hasDoorFrame(frame:Building['frame']){
  return frame!=='ruin'&&frame!=='colonnade'
}
export function checkOpening(n:Node){
  const b=n.body
  if(b.kind!=='building')return
  // The closed facade still contains both posts and the beam.
  if(b.frame==='portal'){
    if(b.width<2.4)throw Error('「'+n.name+'」的大开间面宽至少需要 2.4 米，请加宽建筑或改用其他结构。')
    if(b.floorHeight<2.7)throw Error('「'+n.name+'」的大开间层高至少需要 2.7 米，请提高层高或改用其他结构。')
  }
  if(b.entry==='closed')return
  if(n.rotation[0]||n.rotation[2])throw Error('可步入的首层需要水平楼板，请只绕 Y 轴旋转。')
  if(!hasDoorFrame(b.frame))throw Error('残垣与柱廊没有完整门框。想开门，请改用石拱、木屋、框架、玻璃房或宽门高窗。')
  const {clear,clearance}=opening(b)
  if(clear<=0||clearance<=0)throw Error('请增加面宽或层高，给入口留出空间。')
}

/** Wall strips keep one author ID. A lintel limits the size of an agent
 * that can pass even when the wall opening is wide enough. */
export function walls(n:Node,b:Building):Obstacle[]{
  const [sx,sy,sz]=n.scale, floor=n.position[1], top=plinth+b.floorHeight*b.floors
  const {clear,clearance}=opening(b)
  const list:Obstacle[]=[]
  function strip(center:XZ,w:number,d:number,low=0,high=top){
    list.push({id:n.id,center:worldXZ(n,center),half:[w*sx/2,d*sz/2],
      yaw:n.rotation[1],low:floor+low*sy,high:floor+high*sy,round:false})
  }
  const thick=wallDepth
  for(const side of [-1,1]){
    strip([side*b.width/2,0],thick,b.depth)
    const z=side*b.depth/2
    // Closed buildings compile as a single box. Hosts querying a portal's
    // wall sections directly should also see the lowered front shutter.
    if((side<0&&b.entry!=='through')||(b.frame==='portal'&&b.entry==='closed')){
      strip([0,z],b.width,thick)
      continue
    }
    const wing=(b.width-clear)/2
    for(const sign of [-1,1])strip([sign*(wing+clear)/2,z],wing,thick)
    strip([0,z],clear,thick,landing+clearance)
  }
  if(b.floors>1||b.roof!=='open')strip([0,0],b.width,b.depth,plinth+b.floorHeight-.12,top+.12)
  return list
}
/** Ordered high to low so the upper tread owns the overlap at each nose.
 * Dimensions describe the actual boxes in local metres before node scaling. */
export function entrySlabs(b:Building){
  const front=b.depth/2+b.porch
  const width=b.frame==='portal'?opening(b).clear+.40:Math.min(3.3,b.width*.68)
  // Embed both risers 32 mm in the graded pad. Do not move the tread tops.
  const steps=[.215,.102].map((top,i)=>({
    z:front+.42+i*.34,width:width+i*.28,depth:.5,top,height:top+.032,
  }))
  return [
    {z:0,width:b.width+b.porch*2+.59,depth:front*2+.59,top:landing,height:.16},
    ...steps,
    ...(b.frame==='portal'&&b.entry==='through'?steps.map(s=>({...s,z:-s.z})):[])
  ]
}
export function landingHeight(n:Node,b:Building,p:XZ,slabs=entrySlabs(b)){
  const [x,z]=localXZ(n,p)
  // A linked road terminates exactly on a tread edge. Allow 10 nm locally
  // for the round trip through a rotated, non-uniformly scaled world pose.
  const tolerance=1e-8
  for(const s of slabs)if(Math.abs(x)<=s.width/2+tolerance&&Math.abs(z-s.z)<=s.depth/2+tolerance)
    return n.position[1]+s.top*n.scale[1]
}

/** Horizontal construction area shared by grading and ground cover.
 * Test the union, not a rectangle across the full width of the stairs.
 * A negative distance is inside a slab. Use the maximum axis gap in world
 * metres so a patch of moving blades keeps both sides clear at a corner. */
export function foundation(n:Node,b:Building){
  const slabs=entrySlabs(b)
  const [sx,,sz]=n.scale
  const reach=Math.max(...slabs.map(s=>Math.hypot(s.width*sx/2,(Math.abs(s.z)+s.depth/2)*sz)))
  function gap(p:XZ){
    const [x,z]=localXZ(n,p)
    let distance=Infinity
    for(const s of slabs){
      const dx=(Math.abs(x)-s.width/2)*sx,dz=(Math.abs(z-s.z)-s.depth/2)*sz
      distance=Math.min(distance,Math.max(dx,dz))
    }
    return distance
  }
  return {reach,gap}
}
