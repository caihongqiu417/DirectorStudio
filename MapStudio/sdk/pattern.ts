import {nodeSchema,makeId,type Node,type BodyInput,type XZ,type XYZ} from './model.js'
import {horizontal,rotate,rng,v3} from './geometry.js'
import {crosses,type Footprint} from './layout.js'
import {placeFootprint} from './placement.js'
import type {Op} from './session.js'
import {compile,type Compiled} from './compiler.js'
import {checkDerivedChanges} from './derived-changes.js'
import type {Stroke} from './selection.js'
import {patternStations} from './stroke-pattern.js'

export type PatternFacing=Parameters<typeof patternStations>[3]
/** A sample is a design, not a node. Repeated pieces never inherit authority
 * over the source object, group, path attachment or tabletop. */
export type PatternPiece={
  name:string,body:BodyInput,scale?:XYZ,tint?:string,yaw?:number,lift?:number
}
export type PatternInput={
  stroke:Stroke,pieces:PatternPiece[],count:number,facing:PatternFacing,
  /** Uniform multiplier. Variation is the maximum relative departure from it. */
  scale?:number,variation?:number,seed?:number,
  /** Stable namespace for this preview and its edits. */
  id?:string
}
export type PatternPlan={id:string,nodes:Node[],ops:Op[],length:number,pitch:number,notes:string[]}

export function patternSample(n:Node):PatternPiece{
  if(!['prop','shape','light','building'].includes(n.body.kind)||n.rotation[0]||n.rotation[2])
    throw Error('请先选一个直立的物件。')
  return {name:n.name,body:structuredClone(n.body),scale:[...n.scale],tint:n.tint,yaw:n.rotation[1]}
}

type Envelope=Footprint&{low:number,high:number}
function envelope(site:Compiled,n:Node):Envelope{
  const size=placeFootprint(site,n)
  return {center:horizontal(n.position),yaw:n.rotation[1],half:[size.width/2,size.depth/2],
    entry:0,low:n.position[1]+size.low,high:n.position[1]+size.high}
}
function intersects(a:Envelope,b:Envelope){
  // Touching edges are useful for tiling. Discard round-off below 10 nm.
  if(a.high<=b.low+1e-8||b.high<=a.low+1e-8)return false
  return crosses({...a,half:[Math.max(0,a.half[0]-1e-8),Math.max(0,a.half[1]-1e-8)]},b)
}
function rim(b:Envelope):XZ[]{
  const [w,d]=b.half
  return [[w,d],[w,-d],[-w,d],[-w,-d]].map(([x,z])=>{
    const [u,v]=rotate([x,z],b.yaw)
    return [b.center[0]+u,b.center[1]+v]
  })
}

/** Divide the authored stroke in horizontal metres. A conflicting exact count
 * is never turned into a different count or moved off the line. Intentional
 * overlaps (canopies, decoration) are shown as warnings in the draft. */
export function planPattern(site:Compiled,input:PatternInput):PatternPlan{
  const {pieces,stroke,count,facing,scale=1,variation=0,id=makeId('pattern'),seed=site.world.seed}=input
  if(stroke.surface||!['line','loop'].includes(stroke.tool))throw Error('请在地面上画线或画圈。')
  if(!pieces.length||pieces.length>4||pieces.length>count)throw Error('每种至少摆一件，最多混搭四种。')
  if(!Number.isFinite(scale)||scale<=0||!Number.isFinite(variation)||variation<0||variation>.5||!Number.isSafeInteger(seed))
    throw Error('请检查大小和变化幅度。')
  const {stations,pitch,length}=patternStations(stroke.points,stroke.tool==='loop',count,facing)
  const existing=site.objects.filter(n=>['prop','shape','building'].includes(n.body.kind)).map(n=>({
    name:n.name,box:envelope(site,n),
  }))
  const reserved:Envelope[]=[],notes=new Set<string>()
  let blockedBy:string|undefined
  const {ground}=site,half=site.world.terrain.span/2
  const same=new Set(site.world.nodes.map(n=>n.id))
  const nodes=stations.map(({at,yaw},i)=>{
    const piece=pieces[i%pieces.length],body=piece.body
    if(!['prop','shape','light','building'].includes(body.kind))throw Error('请换成单件形状、建筑、灯或摆件。')
    const random=rng(seed+':'+i)
    const mult=scale*(1+variation*(2*random()-1))
    const size=(piece.scale??[1,1,1]).map(x=>x*mult) as XYZ
    const angle=(facing==='fixed'?piece.yaw??0:yaw)+variation*180*(2*random()-1)
    const terrain=ground.height(at),water=ground.waterAt(at)
    const lift=piece.lift??(body.kind==='light'?2:0)
    const n=nodeSchema.parse({id:id+'_'+i,name:piece.name,body:piece.body,tint:piece.tint,
      scale:size,rotation:[0,angle,0],position:v3(at,lift),snap:'surface'})
    if(same.has(n.id)||site.byId.has(n.id))throw Error('这组物件已存在，请重新开始。')
    const box=envelope(site,{...n,position:v3(at,terrain+lift)})
    const corners=rim(box)
    if(corners.some(([x,z])=>Math.max(Math.abs(x),Math.abs(z))>half+1e-8))
      throw Error('第 '+(i+1)+' 件超出地图，试试缩小或往里画。')
    if(water!==null&&water>terrain+lift)notes.add('有物件在水下')
    if(ground.sample(at).protected)notes.add('有物件落在保护区内')
    if(ground.floor(at,terrain)>terrain+lift+1e-5)notes.add('有物件低于路面或台面，请走近检查')
    if(reserved.some(prev=>intersects(box,prev)))notes.add('相邻物件可能重叠，试试少摆几件')
    blockedBy??=existing.find(v=>intersects(box,v.box))?.name
    reserved.push(box)
    return n
  })
  if(blockedBy)notes.add('可能碰到'+blockedBy)
  // Compare the built result when foundations may grade the ground or new
  // obstacles may displace planted instances. Never re-seed the source.
  if(same.size&&(pieces.some(p=>p.body.kind==='building')||site.world.nodes.some(n=>n.body.kind==='scatter'))){
    const after=compile({...site.world,nodes:[...site.world.nodes,...nodes]})
    for(const note of checkDerivedChanges(site,after,same).notes)notes.add(note)
  }
  return {id,nodes,ops:nodes.map(node=>({op:'insert',node})),length,pitch,notes:[...notes]}
}
