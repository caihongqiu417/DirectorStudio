import { buildNavigation, replayWalk, traceSight, walk, type NavigationInput, type Traversal, type World, type XYZ, type XZ } from '../../sdk/index.js'
import { compileLandform } from '../../sdk/landform/bridge.js'

export type Check = {
  spawns:[string,string], paired:[string,string][], neutral:string[],
  sights:[XZ,XZ][], crossing:[XZ,XZ]
}

/** Analyse the compiled geometry for the supplied rule set. Each tested
 * itinerary gets a separate walk with accumulated error, including turns.
 * A null value is a disconnected route or an unbounded overhead clearance. */
export function survey(world:World,nav:NavigationInput,query:Check,rules:Traversal={}){
  const start=performance.now()
  const site=compileLandform(world)
  const graph=buildNavigation(site,nav,rules)
  const [a,b]=query.spawns
  const direct=(from:string,to:string)=>{
    const j=graph.route(from,to)
    if(!j)return null
    const {length,cost,minWidth,minHeadroom,maxSlope,ascent,descent,detour}=j
    const playback=replayWalk(site,j,rules)
    // At a junction the higher deck temporarily covers the lower road.
    // Keep the raw centreline deviation, but also check the actual support
    // and accumulated XZ drift, independently of the design elevations.
    let feet=j.points[0],drift=0,unsupported=0
    for(let i=1;i<j.points.length;i++){
      const [x,,z]=j.points[i],prev=j.points[i-1]
      const floor=site.ground.floor([x,z],feet[1],rules.step)
      feet=walk(site,feet,x-prev[0],z-prev[2],rules.radius,rules.step,rules)
      drift=Math.max(drift,Math.hypot(feet[0]-x,feet[2]-z))
      unsupported=Math.max(unsupported,Math.abs(feet[1]-floor))
    }
    return {from,to,length,cost,minWidth,minHeadroom,maxSlope,ascent,descent,detour,
      pathIds:[...new Set(j.segments.map(p=>p.source).filter(Boolean))],playback,drift,unsupported}
  }
  const targets=[...new Set(query.paired.flat().concat(query.neutral))]
  const approaches=query.spawns.flatMap(from=>targets.map(to=>direct(from,to)))
  const resources=graph.compare(a,b,targets)
  const equalPairs=[...query.paired,...query.neutral.map(v=>[v,v])].map(([left,right])=>{
    const [x]=graph.costs(a,[left]),[y]=graph.costs(b,[right])
    return {left,right,x,y,error:x===null||y===null?null:Math.abs(x-y)}
  })
  const aim=(p:XZ):XYZ=>[p[0],site.ground.floor(p)+1.67,p[1]]
  const visibility=query.sights.map(([p,q])=>({p,q,hit:traceSight(site,aim(p),aim(q))}))
  const [p,q]=query.crossing
  const feet:XYZ=[p[0],site.ground.floor(p),p[1]]
  const end=walk(site,feet,q[0]-p[0],q[1]-p[1],rules.radius,rules.step,rules)
  const crossError=Math.hypot(q[0]-end[0],q[1]-end[2])
  const forward=direct(a,b),swapped=direct(b,a)
  return {objects:site.objects.length,samples:graph.samples,rejections:graph.rejections.length,examples:graph.rejections.slice(0,4),
    forward,swapped,resources,approaches,equalPairs,visibility,straight:{feet,end,crossError},ms:performance.now()-start}
}
