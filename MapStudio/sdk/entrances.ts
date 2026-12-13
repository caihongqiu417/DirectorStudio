import {dist,localXZ,worldXZ,routeCurve,horizontal} from './geometry.js'
import {pose} from './land.js'
import type {Node,Route,XZ} from './model.js'
import {entrySlabs} from './structure.js'

export type Door=NonNullable<Route['door']>

/** The outside of the last visible tread, in metres. Use exactly the same
 * footprint as drawing, height sampling and host collision. Local +Z is front. */
export function doorPoint(building:Node,side:Door['side']):XZ{
  const b=building.body
  if(b.kind!=='building')throw Error('请先选择一栋建筑。')
  if(b.entry==='closed'||side==='back'&&b.entry!=='through')
    throw Error('「'+building.name+'」的'+(side==='back'?'后':'前')+'门没有打开，请先开放入口或解除连路。')
  const edge=Math.max(...entrySlabs(b).map(s=>s.z+s.depth/2))
  return worldXZ(building,[0,side==='front'?edge:-edge])
}

/** A building may already face a street. Resolve that parent before a new
 * approach road. A road that itself follows a door cannot host this chain. */
export function doorOwner(nodes:ReadonlyMap<string,Node>,id:string){
  const n=nodes.get(id)
  if(n?.body.kind!=='building')throw Error('找不到连接的建筑。请先解除道路与门口的关联。')
  if(!n.anchor)return n
  const street=nodes.get(n.anchor.path)
  if(street?.body.kind!=='path')throw Error('找不到建筑依附的道路。')
  if(street.body.door)throw Error('建筑已经沿一条接到门口的路摆放。请先解除建筑的路径关联。')
  const r={node:street,route:street.body,curve:routeCurve(street,street.body),width:street.body.width*street.scale[0]}
  return {...n,...pose(n,new Map([[street.id,r]]))}
}

/** Recompute only the linked endpoint. Explicit points in the rest of the
 * spline, and paths without door links, never move as a side effect. */
export function alignEntrance(road:Node,building:Node):Node{
  const b=road.body
  if(b.kind!=='path'||!b.door)throw Error('这条路还没有连接门口。')
  if(b.use!=='road'||road.rotation[0]||road.rotation[2]||road.snap!=='surface'||b.height||road.position[1])
    throw Error('连接门口需要贴地的普通道路。要改用途或抬高，请先解除连路。')
  if(building.id!==b.door.building)throw Error('关联的建筑编号不一致。')
  if(building.snap!=='surface'||building.position[1]||building.rotation[0]||building.rotation[2])
    throw Error('门前路只连接贴地、直立的建筑。请先恢复贴地或解除连路。')
  const target=doorPoint(building,b.door.side)
  const points=b.points.slice(0,-1)
  const prev=worldXZ(road,points.at(-1)!)
  const center=horizontal(building.position)
  // The final span must approach the outside of the facade. Do not draw
  // back through the ground floor when the building turns around.
  const run=(prev[0]-target[0])*(target[0]-center[0])+(prev[1]-target[1])*(target[1]-center[1])
  if(run<=0||dist(prev,target)<.01)
    throw Error('「'+road.name+'」从门后穿进了建筑。请转动建筑、改接另一扇门，或把上一点移到门前。')
  if(dist(worldXZ(road,b.points.at(-1)!),target)<1e-7)return road
  return {...road,body:{...b,points:[...points,localXZ(road,target)]}}
}

export function releaseDoor(n:Node):Node{
  if(n.body.kind!=='path'||!n.body.door)return n
  const {door,...body}=n.body
  return {...n,body}
}

/** Single authoring boundary for manual moves, AI plans and host edits.
 * The resulting road update participates in the very same diff and undo. */
export function reconcileEntrances(nodes:Map<string,Node>,original?:ReadonlyMap<string,Node>){
  for(const n of nodes.values()){
    if(n.body.kind!=='path'||!n.body.door)continue
    const next=alignEntrance(n,doorOwner(nodes,n.body.door.building))
    if(next===n)continue
    if(!original)throw Error('「'+n.name+'」的终点与保存的门口位置不一致。')
    if(original.get(n.id)?.locked)throw Error('「'+n.name+'」已锁定，无法随门口移动。请先解锁道路。')
    nodes.set(n.id,next)
  }
}
