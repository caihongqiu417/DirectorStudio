import type {Node,World,XYZ} from './model.js'
import {compile,type Compiled,detach} from './compiler.js'
import {footprint,crosses,type Footprint} from './layout.js'
import {rotate} from './geometry.js'
import {releaseDoor} from './entrances.js'
import {arrange,checkRest} from './arrange.js'
import {supportOrder,toSupport,supportSurfaces} from './rest.js'
import {nodeSchema} from './model.js'
import {regroupCopies} from './minisets/group.js'

// For a group drag the selected ancestor already carries its descendants.
// Keep single-item drags in world axes, including on rotated, resized props.
export function localMotion(site:Compiled,n:Node,delta:XYZ,targets:Set<string>):XYZ {
  if(!n.rest)return delta
  const parent=site.byId.get(n.rest)
  if(!parent){
    if(delta.some(Boolean))throw Error('请先显示下面的物件，再移动「'+n.name+'」。')
    return delta
  }
  let p:Node|undefined=parent
  while(p){
    if(targets.has(p.id))return [0,0,0]
    p=p.rest?site.byId.get(p.rest):undefined
  }
  return toSupport(parent,delta,site.library,true)
}

// A supported arrangement needs room for the whole base, including after
// rotation. Search in physical metres and check every map boundary.
function copyPosition(site:Compiled,n:Node,placed:Footprint[]):XYZ{
  const box=footprint(n,site.library)
  const [x,y,z]=n.position
  if(!box)return [x+1.5,y,z+1.5]
  const [w,d]=box.half,span=site.world.terrain.span/2
  const corner=rotate([w,d],box.yaw),other=rotate([-w,d],box.yaw)
  const maxX=span-Math.max(Math.abs(corner[0]),Math.abs(other[0]))
  const maxZ=span-Math.max(Math.abs(corner[1]),Math.abs(other[1]))
  const offsets=[[1.5,1.5]]
  for(let r=1;r<=5;r++)for(const [u,v] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]])
    offsets.push(rotate([u*(2*w+.08)*r,v*(2*d+.08)*r],box.yaw))
  for(const [dx,dz] of offsets){
    const trial:Footprint={...box,center:[x+dx,z+dz]}
    if(Math.abs(x+dx)>maxX||Math.abs(z+dz)>maxZ||crosses(trial,box))continue
    if(placed.some(p=>crosses(trial,p))||site.obstacles.some(o=>crosses(trial,{...o,entry:0})))continue
    placed.push(trial)
    return [x+dx,y,z+dz]
  }
  throw Error('「'+n.name+'」附近没有足够的空间放下副本。')
}

/** Preserve local transforms throughout a copied arrangement. Copying just
 * one supported item looks for another free position on its existing base. */
export function duplicateGroup(site:Compiled,targets:Node[],stamp:(name:string)=>string){
  const {order}=supportOrder(site.world.nodes)
  const bases=new Set(order.map(n=>n.rest!)),placed:Footprint[]=[]
  const copies=new Map<string,Node>(),supported=new Map<string,Node[]>()
  const selected=new Set(targets.map(n=>n.id))
  const copy=(n:Node)=>({...n,id:stamp(n.name),locked:false,name:n.name+' 副本'})
  for(const n of targets){
    if(n.rest)continue
    const src=site.byId.get(n.id)?.sample===undefined?detach(site,n):nodeSchema.parse({...Object.fromEntries(Object.entries(n).filter(([k])=>k!=='sourceId'&&k!=='sample')),snap:'absolute'})
    const base=n.body.kind==='path'||(n.body.kind==='prop'&&!n.anchor&&n.snap==='surface')?n:src
    const position:XYZ=bases.has(n.id)?copyPosition(site,base,placed):[src.position[0]+1.5,base.position[1],src.position[2]+1.5]
    copies.set(n.id,{...copy(releaseDoor(base)),position})
  }
  for(const n of order){
    const parent=copies.get(n.rest!)
    if(parent)copies.set(n.id,{...copy(n),rest:parent.id})
    else if(selected.has(n.id)){
      const group=supported.get(n.rest!)??[]
      group.push(n)
      supported.set(n.rest!,group)
      copies.set(n.id,copy(n))
    }
  }
  for(const [id,group] of supported){
    const placed=arrange(site,id,group.map(n=>copies.get(n.id)!))
    group.forEach((n,i)=>copies.set(n.id,placed[i]))
  }
  regroupCopies(site.world.nodes,copies.values())
  return [...copies.values()]
}

export type Batch={parent:string,children:Node[],side?:Parameters<typeof arrange>[3]}
export function placeBatches(world:World,nodes:Map<string,Node>,groups:Batch[],put:(node:Node)=>void){
  for(const {parent,children,side} of groups){
    const site=compile({...world,nodes:[...nodes.values()]})
    for(const n of arrange(site,parent,children,side))put(n)
  }
}

/** Existing projects may contain objects hand-placed on a surface. Only
 * suggest a link when it preserves the current pose and actual contact.
 * The caller presents each suggestion for approval. */
export function supportSuggestions(site:Compiled,child:Node):Node[]{
  if(child.rest||child.anchor||child.body.kind!=='prop'||!child.visible||child.rotation[0]||child.rotation[2])return []
  const c=site.byId.get(child.id)
  if(!c)return []
  const options:Node[]=[]
  for(const p of site.objects){
    if(p.id===c.id||p.sample!==undefined||p.body.kind!=='prop'||!supportSurfaces(p,site.library).length)continue
    const position=toSupport(p,c.position,site.library)
    const candidate:Node={...child,rest:p.id,snap:'absolute',position,rotation:[0,c.rotation[1]-p.rotation[1],0]}
    try{checkRest(p,candidate,site.library)}catch{continue}
    options.push(candidate)
  }
  return options
}
