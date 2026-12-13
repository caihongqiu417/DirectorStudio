import {compile} from './compiler.js'
import {Ground,type Road} from './land.js'
import type {Node,World} from './model.js'

// A document with an impossible grade must fail before it can be approved,
// reopened, or exported. Keep the checked field private to the transaction.
// The public compile() API remains independent, with no shared mutable maps.
const checked=new WeakMap<World,Ground>()
function field(doc:World){
  const hit=checked.get(doc)
  if(hit)return hit
  const value=new Ground(doc)
  if(Object.isFrozen(doc))checked.set(doc,value)
  return value
}
export function validateRoadbeds(world:World){
  let visible=false
  for(const n of world.nodes){
    const path=n.body
    if(path.kind!=='path'||path.gradeLimit===undefined)continue
    if(path.use!=='road'||n.snap!=='surface'||path.height||n.position[1]||n.rotation[0]||n.rotation[2])
      throw Error('「'+n.name+'」只能整平贴地道路。请把高度和倾斜设为零，或取消整平。')
    visible||=n.visible
  }
  if(visible)field(world)
}

const tolerance=1e-5 // metres
function deckChange(a:Ground,b:Ground,road:Road,next:Road){
  // An unchanged strip may indirectly follow a neighbouring embankment.
  // Measure at both edges and the centre, including both cut ends.
  const n=Math.ceil(road.curve.length/.25)
  let delta=0
  for(let i=0;i<=n;i++)for(const side of [0,road.width/2,-road.width/2]){
    const t=i/n
    delta=Math.max(delta,Math.abs(a.roadHeight(road,t,side)-b.roadHeight(next,t,side)))
  }
  return delta
}
export type RoadImpact={
  reports:NonNullable<Ground['roadbeds']>['reports']
  disabled:string[]
  shifted:{id:string,name:string,dy:number}[]
  vegetation:number
}
const impacts=new WeakMap<World,WeakMap<World,RoadImpact>>()

// Compare the inputs consumed by Ground, preserving brush order and even
// hidden paths (a building may still follow one). A lamp, prop or sky edit
// should never be reported as earthwork on an already graded map.
const signatures=new WeakMap<World,string>()
function formation(doc:World){
  const hit=signatures.get(doc)
  if(hit!==undefined)return hit
  const nodes=doc.nodes.filter(n=>n.body.kind==='path'||n.visible&&(
    n.body.kind==='patch'||n.body.kind==='building'&&n.snap==='surface'))
  const signature=JSON.stringify([doc.terrain,doc.seed,nodes.map(n=>
    [n.id,n.visible,n.snap,n.position,n.rotation,n.scale,n.anchor,n.body])])
  if(Object.isFrozen(doc))signatures.set(doc,signature)
  return signature
}

/** Read-only impact of the actual before/after pair. No compensating edits
 * to neighbouring objects, even if they are snapped to the ground. */
export function roadImpact(before:World,after:World,enforceLocks=false):RoadImpact|undefined{
  const prior=impacts.get(before)?.get(after)
  if(prior&&!enforceLocks)return prior
  if(![before,after].some(w=>w.nodes.some(n=>n.visible&&n.body.kind==='path'&&n.body.gradeLimit!==undefined)))return
  if(formation(before)===formation(after))return
  const a=field(before),b=field(after)
  const old=new Map(before.nodes.map(n=>[n.id,n]))
  const impact:RoadImpact={reports:new Map(),disabled:[],shifted:[],vegetation:0}
  const protect=(n:Node)=>{
    if(enforceLocks&&n.locked)throw Error('整平会改变已锁定的「'+n.name+'」的位置。请调整路线或先确认解锁。')
  }
  for(const [id,report] of b.roadbeds?.reports??[]){
    const prev=a.roadbeds?.reports.get(id)
    if(!prev||JSON.stringify(report)!==JSON.stringify(prev)||a.roads.get(id)?.route.gradeLimit!==b.roads.get(id)?.route.gradeLimit)
      impact.reports.set(id,report)
  }
  for(const id of a.roadbeds?.reports.keys()??[])if(!b.roadbeds?.reports.has(id))impact.disabled.push(id)
  for(const n of after.nodes){
    const prev=old.get(n.id)
    if(!prev?.visible||!n.visible||n.snap!=='surface')continue
    if(n.body.kind==='path'){
      if(!prev.locked||!['road','bridge','stairs'].includes(n.body.use))continue
      const u=a.roads.get(n.id),v=b.roads.get(n.id)
      if(u&&v&&deckChange(a,b,u,v)>tolerance)protect(prev)
      continue
    }
    if(n.body.kind==='patch'||n.body.kind==='scatter'||prev.body.kind==='path')continue
    if(!prev.locked&&JSON.stringify(prev)!==JSON.stringify(n))continue
    const dy=b.groundPose(n).position[1]-a.groundPose(prev).position[1]
    if(Math.abs(dy)<=tolerance)continue
    protect(prev)
    impact.shifted.push({id:n.id,name:n.name,dy})
  }
  // The same scatter can retain its source data yet produce different
  // instances where a shoulder changed the slope or water clearance.
  if(after.nodes.some(n=>n.visible&&n.body.kind==='scatter'&&old.has(n.id))){
    const x=compile(before),y=compile(after)
    for(const p of x.objects)if(p.sample!==undefined){
      const q=y.byId.get(p.id)
      if(!q||Math.abs(q.position[1]-p.position[1])>tolerance){
        protect(old.get(p.sourceId)!)
        impact.vegetation++
      }
    }
    for(const p of y.objects)if(p.sample!==undefined&&!x.byId.has(p.id)){
      const source=old.get(p.sourceId)
      if(source)protect(source)
      impact.vegetation++
    }
  }
  if(Object.isFrozen(before)&&Object.isFrozen(after)){
    let related=impacts.get(before)
    if(!related)impacts.set(before,related=new WeakMap())
    related.set(after,impact)
  }
  return impact
}
