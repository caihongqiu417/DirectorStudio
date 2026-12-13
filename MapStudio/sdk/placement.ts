import type {Compiled} from './compiler.js'
import type {Building,Node,XZ,XYZ} from './model.js'
import {bounds,clamp,deg,rotate} from './geometry.js'
import {propBox} from './prop-bounds.js'
import {entrySlabs,plinth} from './structure.js'

type Size={width:number,depth:number,low:number,high:number}
type Extent=Size&{x:number,z:number}
export type PlacementMode='free'|'grid'|'edge'
export type PlacementResult={node:Node,guide?:{a:XYZ,b:XYZ},hint?:string}

// Match the stepped top storey, roof rise and flat-deck details of the
// procedural building. The ground outline includes the actual front stairs.
function buildingSize(b:Building):Extent{
  const factor=1-b.stepped*(b.floors-1)/b.floors
  const w=b.width*factor,d=b.depth*factor,short=Math.min(w,d)
  const height=plinth+b.floors*b.floorHeight
  let x=0,back=0,front=0,cap=0
  for(const slab of entrySlabs(b)){
    x=Math.max(x,slab.width/2)
    back=Math.max(back,slab.depth/2-slab.z)
    front=Math.max(front,slab.depth/2+slab.z)
  }
  if(b.roof!=='open'){
    const swept=b.roof==='swept'
    const over=swept?.92+Math.min(1,b.porch*.46):b.roof==='flat'?.2:.56
    // An intermediate swept roof can be wider than the final storey.
    const full=swept&&b.stepped>.05&&b.frame!=='portal'
    const ex=((full?b.width:w)/2+over)*(swept?1.095:1)
    const ez=((full?b.depth:d)/2+over)*(swept?1.095:1)
    x=Math.max(x,ex);back=Math.max(back,ez);front=Math.max(front,ez)
    if(b.roof==='flat'){
      cap=b.detail<=.4?.42:b.frame!=='portal'?1.09:short>=2.5?.894:.42
    }else if(b.roof==='terrace')cap=1.05
    else if(b.roof==='spire')cap=short*.96+.78
    else cap=clamp(short*.32,.95,4.8)+(swept?.78:.315)
  }
  return {x:0,z:(front-back)/2,width:2*x,depth:front+back,low:-.94,high:height+cap}
}

// Local XZ centre can differ from the placement pivot, e.g. an arbitrary
// extrusion, a tilted box or a building with front steps but no rear steps.
function extent(site:Compiled,n:Node):Extent{
  const b=n.body,[sx,sy,sz]=n.scale,[pitch,,roll]=n.rotation
  let size:Extent
  if(b.kind==='prop'){
    const item=site.library.get(b.asset)
    if(!item)throw Error('找不到模型 '+b.asset)
    const measured=propBox({...n,position:[0,0,0],rotation:[pitch,0,roll]},item)
    if(measured)return {x:measured.center[0],z:measured.center[1],width:2*measured.half[0],
      depth:2*measured.half[1],low:measured.low,high:measured.high}
    const h=b.height??item.height,w=2*item.radius*h/item.height
    size={x:0,z:0,width:w,depth:w,low:0,high:h}
  }else if(b.kind==='building')size=buildingSize(b)
  else if(b.kind==='light'){
    // The visible editor bulb, not the cone or illumination range.
    size={x:0,z:0,width:.174,depth:.174,low:-.087,high:.087}
  }else if(b.kind==='shape'&&b.shape!=='extrusion'){
    const arch=b.shape==='arch'
    size={x:0,z:0,width:arch?Math.min(b.width,2*b.height)+.06:b.width,
      depth:b.shape==='ring'?b.depth*.2:b.depth+(arch?.06:0),
      low:arch?-.03:0,high:b.height+(arch?.03:0)}
  }else{
    const r=bounds(b.kind==='path'?b.points:b.area??[[0,0]])
    const pad=b.kind==='path'?b.width:0
    size={x:r.center[0],z:r.center[1],width:r.width+pad,depth:r.depth+pad,
      low:0,high:b.kind==='shape'?b.height:0}
  }
  const {width,depth,low,high,x,z}=size
  if(!pitch&&!roll)return {x:x*sx,z:z*sz,width:width*sx,depth:depth*sz,low:low*sy,high:high*sy}
  // Rotate the scaled box in YXZ order, leaving yaw for the caller.
  const cp=Math.cos(pitch*deg),sp=Math.sin(pitch*deg),cr=Math.cos(roll*deg),sr=Math.sin(roll*deg)
  const cy=(low+high)*sy/2,h=(high-low)*sy
  const y=sr*x*sx+cr*cy,mid=cp*y-sp*z*sz
  const rolled=Math.abs(sr)*width*sx+Math.abs(cr)*h
  const half=(Math.abs(cp)*rolled+Math.abs(sp)*depth*sz)/2
  return {x:cr*x*sx-sr*cy,z:sp*y+cp*z*sz,low:mid-half,high:mid+half,
    width:Math.abs(cr)*width*sx+Math.abs(sr)*h,depth:Math.abs(sp)*rolled+Math.abs(cp)*depth*sz}
}

/** Pivot-centred enclosing dimensions in metres, before horizontal rotation.
 * Static props use the complete measured variant. Procedural geometry uses a
 * construction envelope, not an exact silhouette or a collision guarantee. */
export function placeFootprint(site:Compiled,node:Node):Size{
  const {width,depth,x,z,low,high}=extent(site,node)
  return {width:width+2*Math.abs(x),depth:depth+2*Math.abs(z),low,high}
}

const epsilon=1e-8
type Choice={gap:number,delta:XZ,guide:{a:XYZ,b:XYZ},hint:string,id:string,align:boolean}
const supported=(n:Node)=>['shape','building','prop','light'].includes(n.body.kind)
function at(n:Node,e:Extent):XZ{
  const [x,z]=rotate([e.x,e.z],n.rotation[1])
  return [n.position[0]+x,n.position[2]+z]
}
function shift(node:Node,x:number,z:number):Node{
  return node.position[0]===x&&node.position[2]===z?node:
    {...node,position:[x,node.position[1],z]}
}

/** Snap an authored pivot in XZ only. A guide is in world metres and is
 * transient. Surface-relative Y stays relative even when the ground slopes.
 * No mutation, approval, collision resolution, or attachment is performed. */
export function snapPlacement(site:Compiled,node:Node,mode:PlacementMode,step:number):PlacementResult{
  if(mode==='free'||node.rest||node.anchor||node.locked||!supported(node))return {node}
  if(!Number.isFinite(step)||step<=0)return {node,hint:'间距应大于零'}
  const [x,y,z]=node.position
  const level=(u:number,v:number)=>y+(node.snap==='surface'?site.ground.height([u,v]):0)
  if(mode==='grid'){
    const round=(v:number)=>Math.sign(v)*Math.round(Math.abs(v)/step)*step||0
    const u=round(x),v=round(z)
    if(!Number.isFinite(u+v))return {node}
    const h=level(u,v)
    return {node:shift(node,u,v),hint:'网格 '+step+' 米',guide:{a:[u-step/2,h,v],b:[u+step/2,h,v]}}
  }
  const moving=extent(site,node),[cx,cz]=at(node,moving),floor=level(x,z)
  // Half a step within a 2–40 cm capture band. A short gap between
  // neighbours also permits aligning parallel edges without closing it.
  const limit=clamp(step/2,.02,.4),reach=clamp(step*2,.45,1.5)
  let nearest:Choice|undefined
  for(const original of site.world.nodes){
    if(original.id===node.id||original.rest||original.anchor||!original.visible||!supported(original))continue
    const other=site.byId.get(original.id)
    if(!other)continue
    const fixed=extent(site,other),base=other.position[1]
    if(base+fixed.high<floor+moving.low-limit||base+fixed.low>floor+moving.high+limit)continue
    const yaw=other.rotation[1],[ox,oz]=at(other,fixed)
    const local=rotate([cx-ox,cz-oz],-yaw)
    const angle=(node.rotation[1]-yaw)*deg,c=Math.cos(angle),s=Math.sin(angle)
    const hx=moving.width/2,hz=moving.depth/2
    const span=[Math.abs(c)*hx+Math.abs(s)*hz,Math.abs(s)*hx+Math.abs(c)*hz]
    const half=[fixed.width/2,fixed.depth/2]
    for(const i of [0,1]){
      const j=1-i,d=local[i],along=local[j],sign=d<0?-1:1
      const gap=Math.abs(d)-half[i]-span[i]
      const endGap=Math.abs(along)-half[j]-span[j]
      const align=endGap>epsilon
      if(align){
        if(endGap>reach)continue
      }else if(Math.abs(gap)>limit)continue
      // For an oblique box, only the extreme vertex touches a given plane.
      // Reject candidates whose projected tip misses the finite edge.
      if(!align&&Math.abs(s)>epsilon&&Math.abs(c)>epsilon){
        const tip=Math.sign(c)*s*hx-Math.sign(s)*c*hz
        if(Math.abs(along+sign*(i===0?tip:-Math.sign(c)*s*hz+Math.sign(s)*c*hx))>half[j]+epsilon)continue
      }
      for(const side of align?[-1,1]:[sign]){
        const offset=align?side*(half[i]-span[i])-d:-sign*gap
        const distance=Math.abs(offset)
        if(distance>limit+epsilon)continue
        if(nearest&&(nearest.align!==align?align:
          distance>nearest.gap+epsilon||Math.abs(distance-nearest.gap)<=epsilon&&nearest.id<=other.id))continue
        const delta=rotate(i===0?[offset,0]:[0,offset],yaw)
        const height=Math.max(base+fixed.low,level(x+delta[0],z+delta[1])+moving.low)
        const point=(t:number):XYZ=>{
          const edge=side*half[i]
          const [u,v]=rotate(i===0?[edge,t]:[t,edge],yaw)
          return [ox+u,height,oz+v]
        }
        const a=point(align?Math.min(-half[j],along-span[j]):-half[j])
        const b=point(align?Math.max(half[j],along+span[j]):half[j])
        nearest={gap:distance,delta,guide:{a,b},hint:(align?'对齐 ':'贴齐 ')+other.name,id:other.id,align}
      }
    }
  }
  if(!nearest)return {node}
  const {delta,guide,hint}=nearest
  // Contact calculations project onto rotated axes. At an already seated
  // edge, ignore roundoff instead of slowly drifting on repeated previews.
  return {node:nearest.gap<epsilon?node:shift(node,x+delta[0],z+delta[1]),guide,hint}
}
