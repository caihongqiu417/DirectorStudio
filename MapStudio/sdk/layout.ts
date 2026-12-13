import { Ground, pose, type Road } from './land.js'
import { bounds, clamp, dist, horizontal, lerp, rotate, v3, type Curve } from './geometry.js'
import type { Node, World, XZ, XYZ } from './model.js'
import type { Item } from './library.js'
import { propBox } from './prop-bounds.js'
import { contains, type Stroke } from './selection.js'

/**
 * A planner gives preferred centres. Manual placements are exact. During
 * creation we solve for footprint, entry apron, walkable grade, road alignment
 * and water clearance together. All parameters and costs are metres.
 */
export type Footprint = {center:XZ,half:XZ,yaw:number,entry:number}
export function footprint(n:Node,items:Map<string,Item>):Footprint|undefined {
  const [sx,,sz]=n.scale
  const b=n.body,p=horizontal(n.position)
  let half:XZ,entry=0
  if(b.kind==='building'){
    half=[sx*(b.width/2+b.porch+.3),sz*(b.depth/2+b.porch+.3)]
    entry=.82*sz
  }else if(b.kind==='shape'){
    if(b.shape==='extrusion')return
    half=[b.width*sx/2,b.depth*sz/2]
  }else if(b.kind==='prop'){
    const info=items.get(b.asset)!
    const measured=propBox(n,info)
    if(measured)return {center:measured.center,half:measured.half,yaw:measured.yaw,entry}
    const r=info.radius*(b.height??info.height)/info.height
    half=[r*sx,r*sz]
  }else return
  return {center:p,half,yaw:n.rotation[1],entry}
}

function axes(f:Footprint):[XZ,XZ] {return [rotate([1,0],f.yaw),rotate([0,1],f.yaw)]}
const dot=(x:XZ,y:XZ)=>x[0]*y[0]+x[1]*y[1]
function projection(f:Footprint,axis:XZ) {
  const [x,z]=axes(f)
  return Math.abs(dot(x,axis))*f.half[0]+Math.abs(dot(z,axis))*f.half[1]
}
export function crosses(a:Footprint,b:Footprint) {
  const v:XZ=[a.center[0]-b.center[0],a.center[1]-b.center[1]]
  const r=Math.hypot(...a.half)+Math.hypot(...b.half)
  if(Math.hypot(...v)>=r)return false
  return [...axes(a),...axes(b)].every(axis=>Math.abs(dot(v,axis))<projection(a,axis)+projection(b,axis))
}
function corners(f:Footprint) {
  const [w,d]=f.half, out:XZ[]=[]
  for(const x of [-w,w])for(const z of [-d,d]){
    const [dx,dz]=rotate([x,z],f.yaw)
    out.push([f.center[0]+dx,f.center[1]+dz])
  }
  return out
}
function apron(f:Footprint):Footprint {
  const [dx,dz]=rotate([0,f.half[1]+f.entry/2],f.yaw)
  return {center:[f.center[0]+dx,f.center[1]+dz],half:[Math.min(1.22,f.half[0]/2),f.entry/2],yaw:f.yaw,entry:0}
}
export type LotOptions={yawExplicit:boolean,allowWater:boolean,eitherSide?:boolean}
type Intent=LotOptions&{node:Node}
export type Lots={points:Map<string,Node>,notes:string[]}

export function arrange(world:World,items:Map<string,Item>,pending:Intent[],region?:Stroke):Lots {
  const field=new Ground(world)
  const paths=[...field.roads.values()].filter(r=>r.node.visible)
  const occupied:Footprint[]=[]
  const points=new Map<string,Node>(),notes:string[]=[]
  function reserve(f:Footprint){
    occupied.push(f)
    if(f.entry)occupied.push(apron(f))
  }
  for(const n of world.nodes){
    if(!n.visible)continue
    if(n.rest&&!field.supported(n).visible)continue
    const base=footprint({...n,...(n.rest?field.groundPose(n):pose(n,field.roads))},items)
    if(base)reserve(base)
  }
  function clear(f:Footprint):boolean {
    if(occupied.some(b=>crosses(f,b)))return false
    if(f.entry&&occupied.some(b=>crosses(apron(f),b)))return false
    for(const {curve,width} of paths){
      const d=curve.nearest(f.center)
      const gap=d.distance-width/2
      if(gap>=Math.hypot(...f.half))continue
      if(gap<projection(f,curve.at(d.t).right))return false
    }
    return true
  }
  // Site major footprints before smaller dressing, regardless of token order.
  const area=(n:Node)=>{
    const h=footprint(n,items)?.half
    return h?h[0]*h[1]:0
  }
  for(const {node:n,yawExplicit,allowWater,eitherSide} of [...pending].sort((a,b)=>area(b.node)-area(a.node))){
    const original={...n,...pose(n,field.roads)}
    const base=footprint(original,items)
    if(!base||n.snap==='absolute'||n.position[1]!==0){points.set(n.id,n);continue}
    const needsAccess=n.body.kind==='building'
    const half=world.terrain.span/2
    const radius=Math.hypot(...base.half)
    const within=region?.tool==='loop'?Math.hypot(bounds(region.points).width,bounds(region.points).depth):
      Math.hypot(half+Math.abs(base.center[0]),half+Math.abs(base.center[1]))
    let best:Node|undefined,chosen:Footprint|undefined,cost=Infinity
    function candidate(p:XZ,angle:number,anchor?:Node['anchor'],entryCost=0){
      const displacement=dist(p,base!.center)
      if(displacement>cost||Math.max(Math.abs(p[0]),Math.abs(p[1]))>=half)return
      if(region?.tool==='loop'&&!contains(region,p))return
      const f={...base!,center:p,yaw:angle}
      const pts=corners(f)
      if(pts.some(q=>Math.max(Math.abs(q[0]),Math.abs(q[1]))>half))return
      if(field.sample(p).protected||!clear(f))return
      const height=field.height(p)
      const water=field.waterAt(p)
      if(!allowWater&&water!==null&&height<water)return
      const elevations=pts.map(q=>field.height(q))
      const range=Math.max(...elevations)-Math.min(...elevations)
      const score=displacement+range+entryCost
      if(score>=cost)return
      cost=score
      // For a tilted prop the footprint centre is offset from its pivot.
      // Search by the centre but store the node at its original support point.
      const [dx,dz]=rotate([original.position[0]-base!.center[0],original.position[2]-base!.center[1]],angle-base!.yaw)
      best={...n,position:anchor?[0,n.position[1],0]:v3([p[0]+dx,p[1]+dz],n.position[1]),anchor,
        rotation:[n.rotation[0],anchor?.face?0:angle,n.rotation[2]]}
      chosen=f
    }
    if(n.anchor) {
      candidate(base.center,base.yaw,n.anchor)
      // A default side is a preference. If this station faces a cliff,
      // water or an occupied lot, test an otherwise identical opposite lot.
      // Keep manual anchors, explicit sides and authored yaw unchanged.
      if(!best&&eitherSide&&!yawExplicit&&n.anchor.face){
        const anchor={...n.anchor,side:-n.anchor.side}
        const mirrored={...n,anchor}
        const lot=footprint({...mirrored,...pose(mirrored,field.roads)},items)
        if(lot)candidate(lot.center,lot.yaw,anchor)
      }
      if(!best)throw Error(n.name+' 在沿线位置没有足够空间。调整数量、间距或占地尺寸再预览。')
    }else{
      // Prefer a legal parcel where the facade faces a nearby thoroughfare.
      const roads=paths.filter(r=>r.route.use==='road')
      const useRoad=needsAccess&&!yawExplicit&&roads.length>0
      if(useRoad)for(const road of roads){
        const nearest=road.curve.nearest(base.center)
        const side=base.half[1]+base.entry+road.width/2
        if(nearest.distance>side+radius)continue
        for(const sign of [1,-1]){
          const at=road.curve.at(nearest.t,side*sign)
          candidate(at.point,at.yaw-90*sign,{path:road.node.id,t:nearest.t,side:side*sign,face:true})
        }
      }
      const step=Math.max(.25,Math.min(...base.half))
      const costOfInaccessibleDoor=useRoad&&best?radius:0
      // Distance to the nearest free road edge depends on the road, even
      // for a very small object. A radius based on the prop alone can leave
      // every candidate inside a carriageway.
      for(const path of paths) {
        const near=path.curve.nearest(base.center)
        if(near.distance>radius+path.width/2)continue
        const lateral=projection(base,path.curve.at(near.t).right)+path.width/2
        for(const side of [1,-1])
          candidate(path.curve.at(near.t,(lateral+step/2)*side).point,base.yaw,undefined,costOfInaccessibleDoor)
      }
      candidate(base.center,base.yaw,undefined,costOfInaccessibleDoor)
      // Distance bounds the cost from below. Visit neighbouring lots
      // until the best parcel wins or the whole search domain is exhausted.
      // Far from the requested centre use increasing inter-sample distances
      // so a small prop in a kilometre-wide lake cannot stall the planner.
      const pitch=(r:number)=>Math.max(step,Math.sqrt(r*step)/Math.PI)
      for(let r=step;r<=within&&r<cost;r+=pitch(r)){
        const count=Math.ceil(2*Math.PI*r/pitch(r))
        for(let j=0;j<count;j++){
          const a=2*Math.PI*j/count
          candidate([base.center[0]+Math.sin(a)*r,base.center[1]+Math.cos(a)*r],base.yaw,undefined,costOfInaccessibleDoor)
        }
      }
    }
    if(!chosen||!best)throw Error('「'+n.name+'」附近没有符合占地、边界和水位的空位。请选择更大的区域或调整位置。')
    const moved=dist(base.center,chosen.center)
    if(moved>.05)notes.push(n.name+' 按净空与地势移开 '+moved.toFixed(2)+' m')
    reserve(chosen);points.set(n.id,best)
  }
  return {points,notes}
}
