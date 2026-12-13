/**
 * Gameplay data travels with a world but is independent of any particular
 * ruleset. All coordinates are metres. A marker can follow a spline or
 * an object's local approach point, or stay fixed in the X/Z plane.
 * Links are directed by default.
 */
import { z } from 'zod'
import { loop, nodeSchema, xz, type XYZ, type XZ } from './model.js'
import { dist, lerp, mid, polygonArea, segmentT } from './geometry.js'
import type { Road } from './land.js'

const id=nodeSchema.shape.id
const feature={id,tags:z.array(z.string().min(1).max(96)).max(32).default([])}
export const navigationSchema=z.strictObject({
  format:z.literal('zaojing/navigation@1').default('zaojing/navigation@1'),
  worldId:id,
  markers:z.array(z.union([
    z.strictObject({...feature,at:xz}),
    z.strictObject({...feature,object:id,offset:xz}),
    z.strictObject({...feature,path:id,t:z.number().min(0).max(1)}),
  ])).max(50000).default([]),
  regions:z.array(z.strictObject({...feature,area:loop})).max(5000).default([]),
  links:z.array(z.strictObject({
    ...feature,from:id,to:id,twoWay:z.boolean().default(false),
    // Vertical lift at the midpoint, above the linear chord. 0 = follow floor.
    lift:z.number().min(0).max(5000).default(0),
  })).max(50000).default([]),
}).superRefine(({markers,regions,links},ctx)=>{
  const seen=new Set<string>()
  for(const f of [...markers,...regions,...links]){
    if(seen.has(f.id))ctx.addIssue({code:'custom',message:'重复标记或连接编号 '+f.id})
    seen.add(f.id)
  }
  const anchors=new Set(markers.map(m=>m.id))
  for(const l of links)if(!anchors.has(l.from)||!anchors.has(l.to)||l.from===l.to)
    ctx.addIssue({code:'custom',message:'连接需要两个不同的有效标记 '+l.id})
  for(const r of regions)if(!polygonArea(r.area))
    ctx.addIssue({code:'custom',message:'区域缺少有效面积 '+r.id})
})
export type NavigationData=z.infer<typeof navigationSchema>
export type NavigationInput=z.input<typeof navigationSchema>

/** Uniform centre spacing in metres. Hex coordinates are axial q,r. */
export function gridPoint(kind:'hex'|'square',q:number,r:number,spacing:number):XZ {
  return kind==='hex'?[spacing*(q+r/2),spacing*r*Math.sqrt(3)/2]:[spacing*q,spacing*r]
}

export type Crossing={a:Road,b:Road,ta:number,tb:number}
type Segment={road:Road,i:number,p:XZ,q:XZ,left:number,right:number,top:number,bottom:number}
// Merge only numerical duplicates at sub-millimetre scale. Deliberate gaps
// between centre lines require a link. They must not create implicit turns.
export const epsilon=1e-6
const cross=(a:XZ,b:XZ)=>a[0]*b[1]-a[1]*b[0]
const sub=(a:XZ,b:XZ):XZ=>[a[0]-b[0],a[1]-b[1]]

/** Sweep the exact polylines used by Curve.at, including T and loop junctions.
 * Do not merge floors here: the agent's step/drop limits decide on each turn. */
export function crossings(roads:Road[]):Crossing[]{
  const all:Segment[]=[]
  for(const road of roads)for(let i=1;i<road.curve.points.length;i++){
    const p=road.curve.points[i-1],q=road.curve.points[i]
    all.push({road,i,p,q,left:Math.min(p[0],q[0]),right:Math.max(p[0],q[0]),top:Math.min(p[1],q[1]),bottom:Math.max(p[1],q[1])})
  }
  const result:Crossing[]=[],seen=new Set<string>()
  function hit(a:Segment,b:Segment,u:number,v:number){
    const parameter=({road,i}:Segment,t:number)=>lerp(road.curve.lengths[i-1],road.curve.lengths[i],t)/road.curve.length
    const ta=parameter(a,u),tb=parameter(b,v)
    const key=(r:Road,t:number)=>r.node.id+':'+Math.round(t*r.curve.length/epsilon)
    const pair=[key(a.road,ta),key(b.road,tb)].sort().join('|')
    if(seen.has(pair))return
    seen.add(pair)
    result.push({a:a.road,b:b.road,ta,tb})
  }
  const active:Segment[]=[]
  for(const b of all.sort((a,b)=>a.left-b.left)){
    for(let i=active.length-1;i>=0;i--){
      const a=active[i]
      if(a.right<b.left-epsilon){active[i]=active.at(-1)!;active.pop();continue}
      if(a.bottom<b.top-epsilon||b.bottom<a.top-epsilon)continue
      if(a.road===b.road&&Math.abs(a.i-b.i)<=1)continue
      const x=sub(a.q,a.p),z=sub(b.q,b.p),d=sub(b.p,a.p)
      const det=cross(x,z)
      if(Math.abs(det)>Number.EPSILON){
        const u=cross(d,z)/det,v=cross(d,x)/det
        if(u>=0&&u<=1&&v>=0&&v<=1)hit(a,b,u,v)
      }
      // Endpoint projection also handles collinear shared segments.
      for(const [first,second] of [[a,b],[b,a]])for(const u of [0,1]){
        const p=u?first.q:first.p,v=segmentT(p,second.p,second.q)
        if(dist(p,mid(second.p,second.q,v))<=epsilon)hit(first,second,u,v)
      }
    }
    active.push(b)
  }
  return result
}

export type Passage={
  from:number,to:number,kind:'path'|'turn'|'grid'|'link'|'approach',
  source?:string,lift?:number,length:number,cost:number,minWidth:number,minHeadroom:number|null,
  ascent:number,descent:number,maxSlope:number,points:XYZ[]
}
export type Rejection={
  reason:'boundary'|'obstacle'|'overhead'|'water'|'narrow'|'slope'|'step'|'drop'|'region'|'jump'|'unsupported',
  at:XYZ,blocker?:string,source?:string
}
export type Journey={
  length:number,cost:number,detour:number|null,minWidth:number|null,minHeadroom:number|null,
  ascent:number,descent:number,maxSlope:number,segments:Passage[],points:XYZ[]
}
type Tree={costs:Float64Array,via:(Passage|undefined)[]}

/** Directed shortest paths. A query from a base to several resources shares
 * one search. The previous tree is discarded when the start changes. */
export class NavigationGraph {
  readonly edges:Passage[][]
  private previous?:{start:number,tree:Tree}
  constructor(
    readonly vertices:XYZ[],
    readonly markers:ReadonlyMap<string,number>,
    readonly rejections:Rejection[],
    passages:Passage[],
    readonly samples:number,
  ){
    this.edges=vertices.map(()=>[])
    for(const p of passages)this.edges[p.from].push(p)
  }

  private search(start:number):Tree{
    if(this.previous?.start===start)return this.previous.tree
    const costs=new Float64Array(this.vertices.length).fill(Infinity)
    const via:(Passage|undefined)[]=[]
    const heap:[number,number][]=[]
    function push(vertex:number,cost:number){
      let i=heap.length
      while(i>0){
        const parent=(i-1)>>1
        if(heap[parent][1]<=cost)break
        heap[i]=heap[parent]
        i=parent
      }
      heap[i]=[vertex,cost]
    }
    function pop(){
      const first=heap[0],last=heap.pop()!
      if(heap.length){
        let i=0
        while(i*2+1<heap.length){
          let j=i*2+1
          if(j+1<heap.length&&heap[j+1][1]<heap[j][1])j++
          if(last[1]<=heap[j][1])break
          heap[i]=heap[j]
          i=j
        }
        heap[i]=last
      }
      return first
    }
    costs[start]=0
    push(start,0)
    while(heap.length){
      const [v,c]=pop()
      if(c>costs[v])continue
      for(const edge of this.edges[v]){
        const candidate=c+edge.cost
        if(candidate>=costs[edge.to])continue
        costs[edge.to]=candidate
        via[edge.to]=edge
        push(edge.to,candidate)
      }
    }
    const tree={costs,via}
    this.previous={start,tree}
    return tree
  }
  private marker(id:string){
    const vertex=this.markers.get(id)
    if(vertex===undefined)throw Error('未知标记 '+id)
    return vertex
  }
  /** null denotes unreachable. Never substitute a Euclidean estimate. */
  costs(from:string,targets:readonly string[]){
    const tree=this.search(this.marker(from))
    return targets.map(id=>{
      const cost=tree.costs[this.marker(id)]
      return Number.isFinite(cost)?cost:null
    })
  }
  compare(a:string,b:string,targets:readonly string[]){
    const left=this.costs(a,targets),right=this.costs(b,targets)
    return targets.map((id,i)=>{
      const x=left[i],y=right[i]
      const delta=x===null||y===null?null:Math.abs(x-y)
      return {id,left:x,right:y,delta,relative:x===null||y===null?null:x+y===0?0:2*delta!/(x+y)}
    })
  }
  route(from:string,to:string):Journey|null{
    const start=this.marker(from),end=this.marker(to)
    const {via,costs}=this.search(start)
    if(!Number.isFinite(costs[end]))return null
    const segments:Passage[]=[]
    for(let i=end;i!==start;i=via[i]!.from)segments.push(via[i]!)
    const points=[this.vertices[start]]
    let length=0,ascent=0,descent=0,maxSlope=0,minWidth=Infinity,minHeadroom=Infinity
    for(const p of segments.reverse()){
      for(let i=1;i<p.points.length;i++)points.push(p.points[i])
      length+=p.length
      ascent+=p.ascent
      descent+=p.descent
      minWidth=Math.min(minWidth,p.minWidth)
      minHeadroom=Math.min(minHeadroom,p.minHeadroom??Infinity)
      maxSlope=Math.max(maxSlope,p.maxSlope)
    }
    const [x,y,z]=this.vertices[start],[u,v,w]=this.vertices[end]
    const chord=Math.hypot(x-u,y-v,z-w)
    return {length,cost:costs[end],detour:chord>epsilon?length/chord:null,ascent,descent,maxSlope,
      minWidth:Number.isFinite(minWidth)?minWidth:null,minHeadroom:Number.isFinite(minHeadroom)?minHeadroom:null,segments,points}
  }
}
