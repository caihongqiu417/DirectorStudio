import {obstacleSweep} from './walk-segment.js'
import type { Node, World, XYZ, XZ, Prop, Scatter } from './model.js'
import { makeId, nodeSchema } from './model.js'
import { Ground,walker } from './land.js'
export {walker} from './land.js'
import { walls } from './structure.js'
import { propBox } from './prop-bounds.js'
import { groveSampler } from './grove.js'
import {releaseDoor} from './entrances.js'
import { catalog, type Item } from './library.js'
import { bounds, clamp, dist2, hash, horizontal, inside, lerp, localXZ, polygonArea, rng, rotate, v3, worldXZ } from './geometry.js'
import type { Op } from './session.js'

export type PlacedNode = Node & { sourceId:string, sample?:number }
export type Obstacle={
  id:string, center:XZ, yaw:number, half:XZ, round:boolean, low:number, high:number
}
export type Compiled = {
  readonly world:World
  readonly ground:Ground
  readonly library:Map<string,Item>
  readonly objects:PlacedNode[]
  readonly byId:Map<string,PlacedNode>
  readonly obstacles:Obstacle[]
  /** Optional exact volumes already handled by ground.walkSpace. The side
   * outlines support distance measurements without adding a second collider. */
  readonly sections?:ReadonlyArray<{
    id:string
    side?:{low:number,high:number,outline:XZ[]}
    at:(p:XZ)=>{low:number,high:number}[]
  }>
  readonly notes:string[]
}
export function overlaps(ob:Obstacle,p:XZ,r:number) {
  if(ob.round) return dist2(ob.center,p)<(ob.half[0]+r)**2
  const [x,z]=rotate([p[0]-ob.center[0],p[1]-ob.center[1]],-ob.yaw)
  return Math.abs(x)<ob.half[0]+r && Math.abs(z)<ob.half[1]+r
}

function box(n:PlacedNode,items:Map<string,Item>):Obstacle|undefined{
  const b=n.body,[sx,sy,sz]=n.scale
  const common={id:n.id,center:horizontal(n.position),yaw:n.rotation[1],low:n.position[1]}
  if(b.kind==='building'||b.kind==='shape'){
    const height=b.kind==='building'?b.floorHeight*b.floors:b.height
    return {...common,half:[b.width*sx/2,b.depth*sz/2],high:common.low+height*sy,round:b.kind==='shape'&&b.shape==='cylinder'}
  }
  if(b.kind==='prop'&&b.solid){
    const item=items.get(b.asset)!
    const measured=propBox(n,item)
    if(measured)return measured
    const h=b.height??item.height
    const radius=item.radius*h/item.height*Math.max(sx,sz)
    return {...common,half:[radius,radius],high:common.low+h*sy,round:true}
  }
}

// Divide only the physical blocker. Placement and vegetation still reserve
// the complete footprint, and all three boxes belong to the same object.
function portalBoxes(n:PlacedNode,item:Item,outer:Obstacle):Obstacle[]|undefined{
  const {portal,bounds}=item
  if(!portal||bounds?.length!==1||bounds[0].low!==0||outer.round||n.rotation[0]||n.rotation[2])return
  const [w,d]=outer.half
  const opening=w*(portal.width/bounds[0].width)
  const ceiling=outer.low+(outer.high-outer.low)*portal.height
  if(!(d>0&&opening>0&&opening<w&&ceiling>outer.low&&ceiling<outer.high))return
  const jamb=(side:number):Obstacle=>{
    const [dx,dz]=rotate([side*(w+opening)/2,0],outer.yaw)
    return {...outer,high:ceiling,center:[outer.center[0]+dx,outer.center[1]+dz],half:[(w-opening)/2,d]}
  }
  return [{...outer,low:ceiling},jamb(-1),jamb(1)]
}

const legacyClearance=.2

/** A fixed catalogue choice applies to one static assembly, not each ID
 * in a mixture. Its half diagonal covers all possible random yaw angles. */
export function fixedScatterRadius(b:Scatter,library:ReadonlyMap<string,Item>){
  if(b.variant===undefined)return
  if(b.assets.length!==1||b.grove)throw Error('固定变体只能用于单一模型的普通散布。混种或种花草前请取消固定。')
  const item=library.get(b.assets[0]),box=item?.bounds?.[b.variant]
  if(!item||!box||!item.variants?.[b.variant])throw Error('散布的变体编号无效，请重新选择模型。')
  return item.height*Math.hypot(box.width,box.depth)/2
}

/** A stable cell id, not an ordinal among accepted instances, survives exclusions.
 * A road can remove a swath of trees without changing the trees on the far bank. */
function populate(source:Node,b:Scatter,site:Compiled,fixedRadius?:number) {
  const {ground,library}=site
  const group=b.area.map(p=>worldXZ(source,p))
  const area=polygonArea(group), bounds2=bounds(group)
  const spacing=Math.max(b.spacing,2*(fixedRadius??0)*b.maxScale)
  const cell=Math.max(spacing,Math.sqrt(100/b.density))
  const cols=Math.ceil(bounds2.width/cell),rows=Math.ceil(bounds2.depth/cell)
  if(cols*rows>50000) throw Error(source.name+' 范围过密，请减小笔刷密度或分区。')
  const exclude=new Set(b.excluded)
  const accepted=new Map<number,XZ>(), items:PlacedNode[]=[]
  const roads=Array.from(ground.roads.values()).filter(r=>r.node.visible)
  for(let j=0;j<rows;j++) for(let i=0;i<cols;i++){
    const index=i+j*cols, random=rng(b.seed+':'+index)
    const p:XZ=[bounds2.left+(i+random())*cell,bounds2.top+(j+random())*cell]
    if(!inside(p,group))continue
    const asset=b.assets[Math.floor(random()*b.assets.length)],info=library.get(asset)!
    const size=lerp(b.minScale,b.maxScale,random())
    const radius=(fixedRadius??info.radius)*size
    if(fixedRadius!==undefined&&Math.max(Math.abs(p[0]),Math.abs(p[1]))+radius>site.world.terrain.span/2)continue
    const y=ground.height(p),water=ground.waterAt(p)
    if(ground.sample(p).clear||ground.sample(p).protected||(water!=null&&water>y-.04))continue
    if(ground.slope(p)>b.maxSlope)continue
    if(b.avoidRoads&&roads.some(r=>r.curve.nearest(p).distance<r.width*.5+radius+.32)) continue
    if(site.obstacles.some(o=>overlaps(o,p,radius+legacyClearance)))continue
    let near=false
    for(let a=Math.max(0,j-1);a<=j;a++) for(let c=Math.max(0,i-1);c<=Math.min(cols-1,i+1);c++){
      const q=accepted.get(a*cols+c)
      if(q&&dist2(q,p)<spacing*spacing)near=true
    }
    if(near)continue
    // Keep the sample's reserved spacing when the user extracts an instance.
    accepted.set(index,p)
    if(exclude.has(index))continue
    const body:Prop={kind:'prop',asset,solid:info.solid,variant:b.variant??hash(source.id+'__'+index)%3}
    items.push({...source,body,sourceId:source.id,id:source.id+'__'+index,sample:index,
      name:info.name+' '+(index+1),rotation:[0,random()*360,0],
      scale:[size,size,size],position:v3(p,(source.snap==='surface'?y:0)+source.position[1])})
  }
  if(!items.length&&area>0&&exclude.size===0) site.notes.push(source.name+' 没有适合落脚的采样点。')
  return items
}

export function compile(world:World):Compiled {
  const ground=new Ground(world), items=catalog(world)
  const result:Compiled={world,ground,library:items,objects:[],byId:new Map(),obstacles:[],notes:[]}
  const register=(n:PlacedNode)=>{
    if(result.byId.has(n.id))throw Error('展开后的编号重复 '+n.id)
    result.objects.push(n);result.byId.set(n.id,n)
    if(n.body.kind==='building'&&n.body.entry!=='closed'){
      result.obstacles.push(...walls(n,n.body))
      return
    }
    const ob=box(n,items)
    if(!ob)return
    const split=n.body.kind==='prop'?portalBoxes(n,items.get(n.body.asset)!,ob):undefined
    if(split)result.obstacles.push(...split)
    else result.obstacles.push(ob)
  }
  for(const n of world.nodes){
    if(!n.visible||n.body.kind==='scatter'||(n.rest&&!ground.supported(n).visible))continue
    const at=['path','patch'].includes(n.body.kind)?{}:ground.groundPose(n)
    register({...n,...at,sourceId:n.id})
  }
  // Open a doorway without re-seeding plants inside a furnished floor.
  // Planting reserves the entire footprint, walkers only collide with walls.
  const planting={...result,obstacles:result.objects.flatMap(n=>box(n,items)??[])}
  for(const n of world.nodes) if(n.body.kind==='scatter'){
    const radius=fixedScatterRadius(n.body,items)
    if(!n.visible||n.body.grove)continue
    for(const instance of populate(n,n.body,planting,radius)){
      register(instance)
      const reserved=box(instance,items)
      if(reserved)planting.obstacles.push(reserved)
    }
  }
  // Legacy scatter keeps its placement and reservations even when a new
  // ground-cover layer is inserted earlier in the document.
  let grow:ReturnType<typeof groveSampler>|undefined
  for(const n of world.nodes)if(n.visible&&n.body.kind==='scatter'&&n.body.grove){
    grow??=groveSampler(result,overlaps,legacyClearance)
    for(const instance of grow(n,n.body))register(instance)
  }
  return result
}

/** Promote one generated object to an authored object in the same transaction.
 * The instancer gets an exclusion and the new object keeps the exact visible pose. */
export function extract(site:Compiled,id:string,remove=false):Op[] {
  return separate(site,[id],remove).ops
}

/** Batch extraction writes each scatter source once, keeping all exclusions. */
export function separate(site:Compiled,ids:Iterable<string>,remove=false) {
  const groups=new Map<string, Set<number>>()
  const promoted=new Map<string,Node>()
  for(const id of new Set(ids)) {
  const sample=site.byId.get(id)
  if(!sample||sample.sample===undefined) throw Error('请选择一株生成的实例。')
  const source=site.world.nodes.find(n=>n.id===sample.sourceId)!
  if(source.body.kind!=='scatter')throw Error('这不是散布实例。')
  const mask=groups.get(sample.sourceId)??new Set(source.body.excluded)
  mask.add(sample.sample)
  groups.set(source.id,mask)
  if(!remove){
    const {sourceId,sample:index,...node}=sample
    promoted.set(id,{...node,id:makeId('item'),position:[node.position[0],source.position[1],node.position[2]]})
  }
  }
  const ops:Op[]=[]
  for(const source of site.world.nodes){
    const mask=groups.get(source.id)
    if(mask&&source.body.kind==='scatter')
      ops.push({op:'replace',node:{...source,body:{...source.body,excluded:[...mask]}}})
  }
  for(const node of promoted.values())ops.push({op:'insert',node})
  return {ops,promoted}
}

export function detach(site:Compiled,n:Node):Node {
  const pose=site.ground.groundPose(n)
  const fixed:Node={...n,...pose,anchor:undefined,snap:'absolute'}
  delete fixed.rest
  return fixed
}

/** Keep detached children in the world if their parent path is removed. */
export function removeNodes(site:Compiled,ids:string[]):Op[]{
  const removing=new Set(ids)
  const singles=ids.filter(id=>{
    const n=site.byId.get(id)
    return n?.sample!==undefined&&!removing.has(n.sourceId)
  })
  const {ops}=separate(site,singles,true)
  for(const n of site.world.nodes){
    if(removing.has(n.id))ops.push({op:'delete',id:n.id})
    else if(n.anchor&&removing.has(n.anchor.path))ops.push({op:'replace',node:detach(site,n)})
    else if(n.body.kind==='path'&&n.body.door&&removing.has(n.body.door.building))
      ops.push({op:'replace',node:releaseDoor(n)})
  }
  return ops
}

/** Metres. Height is standing clearance, drop is maximum descent in a
 * substep, wade is allowed water depth above the actual walking surface. */
export type WalkOptions={height?:number,drop?:number,wade?:number}
export function walk(site:Compiled,feet:XYZ,dx:number,dz:number,radius:number=walker.radius,step:number=walker.step,options:WalkOptions={}):XYZ {
  const {height=walker.height,drop=walker.drop,wade=walker.wade}=options
  if(![dx,dz,radius,step,height,drop,wade].every(Number.isFinite)||radius<=0||height<=0||step<0||drop<0||wade<0)
    throw Error('步行参数无效，请检查步长、半径、净高、落差和涉水深度。')
  if(!dx&&!dz)return [...feet]
  // Advance along the requested heading. Splitting every diagonal into X
  // then Z first made a narrow rotated corner passable in one direction only.
  const count=Math.max(1,Math.ceil(Math.hypot(dx,dz)/radius))
  if(!Number.isSafeInteger(count))throw Error('步行距离与半径之比过大。')
  let [x,y,z]=feet
  // The navigation graph reserves the avatar's full radius at the boundary.
  // Use the same footprint in free walking, including diagonal approaches.
  const span=site.world.terrain.span/2-radius
  if(span<0)return [...feet]
  const barriers=[...site.ground.roads.values()].filter(r=>r.node.visible&&['wall','fence','rail'].includes(r.route.use))
  function advance(sx:number,sz:number){
    // A legacy spawn can already be outside the usable area. Let it move
    // inward gradually instead of snapping it through intervening geometry.
    const p:XZ=[clamp(x+sx,Math.min(x,-span),Math.max(x,span)),
      clamp(z+sz,Math.min(z,-span),Math.max(z,span))]
    const {floor,ceiling,support}=site.ground.walkSpace(p,y,step)
    if(floor-y>step||y-floor>drop||ceiling-floor<height||support<radius)return false
    const water=site.ground.waterAt(p)
    if(water!==null&&water-floor>wade)return false
    const from:XYZ=[x,y,z],to=v3(p,floor)
    for(const o of site.obstacles){
      if(o.high<=Math.min(y,floor)||o.low>=Math.max(y,floor)+height)continue
      const platform=site.ground.isPlatform(o.id)
      if(o.low<floor+height&&o.high>floor&&overlaps(o,p,radius)&&
          (platform?!site.ground.stepEdge(o.id,p,floor,step):o.high>floor+.28))return false
      // Preserve the caller's step allowance and legacy decorative trim.
      if(o.high<=Math.min(y,floor)+(platform?step:.28))continue
      const hit=obstacleSweep(o,from,to,height,radius)
      // Allow leaving an invalid legacy spawn; never allow crossing the solid.
      if(hit&&hit.t>0)return false
    }
    if(barriers.some(r=>r.curve.nearest(p).distance<r.width/2+radius))return false
    x=p[0]; z=p[1]; y=floor
    return true
  }
  const sx=dx/count,sz=dz/count
  for(let i=0;i<count;i++){
    if(advance(sx,sz))continue
    if(!sx||!sz)break
    // Only slide when the intended step was genuinely obstructed.
    if(Math.abs(sx)>=Math.abs(sz)){
      if(!advance(sx,0)&&!advance(0,sz))break
    }else if(!advance(0,sz)&&!advance(sx,0))break
  }
  return [x,y,z]
}
