import {
  compile, dist, edgeDistance, epsilon, horizontal, inside, relocate, rotate, Session,
  traversalSchema, walker, type Compiled, type Node, type Obstacle, type Op, type XZ,
} from '../index.js'
import { crosses, footprint } from '../layout.js'
import { evaluatePlaySpace, type PlayReport, type PlayRules } from './evaluate.js'

// Same allowance for mesh/deck contact as relocate, in metres.
const contact=.002
function supported(site:Compiled,n:Node){
  const p=horizontal(n.position),y=n.position[1],g=site.ground
  return Math.abs(g.floor(p,y,contact)-y)<=contact
}

// The navigation kernel expands each local half-axis of a box by the
// avatar radius. Expanding an already projected box underestimates this
// clearance on the diagonal. A circular proxy needs just one radius.
function projection(o:Obstacle,axis:XZ,radius:number){
  if(o.round)return Math.max(...o.half)+radius
  const [x,z]=rotate(axis,-o.yaw)
  return Math.abs(x)*(o.half[0]+radius)+Math.abs(z)*(o.half[1]+radius)
}

function freeLanding(site:Compiled,id:string){
  const n=site.byId.get(id)!,ob=site.obstacles.find(o=>o.id===id)!
  if(!supported(site,n))return false
  const g=site.ground,extent=site.world.terrain.span/2
  const center=ob.center,half:XZ=ob.round?[Math.max(...ob.half),Math.max(...ob.half)]:ob.half
  const reach=Math.hypot(...half)
  const box={center,half,yaw:ob.yaw,entry:0}
  if(site.obstacles.some(o=>o.id!==id&&crosses(box,{...o,entry:0})))return false
  for(const other of site.objects){
    if(other.id===id)continue
    // Include visible decorative props and building aprons, even where the
    // runtime body's coarse wall proxies would allow a walker.
    const f=footprint(other,site.library)
    if(f&&crosses(box,{...f,half:[f.half[0],f.half[1]+f.entry]}))return false
  }
  for(const road of g.roads.values()){
    if(!road.node.visible||!['wall','fence','rail','river'].includes(road.route.use))continue
    if(road.curve.nearest(center).distance<reach+road.width/2)return false
  }
  for(const m of g.masks){
    if(m.patch.mode!=='protect'&&m.patch.mode!=='water')continue
    if(inside(center,m.points)||edgeDistance(center,m.points)<reach)return false
  }
  for(const x of [-half[0],0,half[0]])for(const z of [-half[1],0,half[1]]){
    const [dx,dz]=rotate([x,z],ob.yaw),p:XZ=[center[0]+dx,center[1]+dz]
    if(Math.max(Math.abs(p[0]),Math.abs(p[1]))>extent)return false
    const water=g.waterAt(p)
    if(water!==null&&water>g.height(p))return false
    const {floor,ceiling}=g.walkSpace(p,n.position[1],walker.step)
    if(ceiling<ob.high||Math.abs(floor-n.position[1])>walker.step)return false
  }
  return true
}

// A single authored edit can release or suppress a scatter candidate.
// Preserve the entire expansion, including stable sample IDs and variants.
function sameSamples(before:Compiled,after:Compiled){
  return before.objects.length===after.objects.length&&before.objects.every(n=>
    n.sample===undefined||JSON.stringify(n)===JSON.stringify(after.byId.get(n.id)))
}

function safeResult(a:PlayReport,b:PlayReport,index:number,radius:number){
  const follows=(walk:PlayReport['routes'][number]['walk'])=>
    walk?.maxError!==undefined&&walk.maxError<=radius
  const target=b.routes[index]
  if(target.directFailure||!follows(target.directWalk)||!follows(target.walk))return false
  if(a.goals.some((g,i)=>g.ok&&!b.goals[i].ok||!g.failure&&b.goals[i].failure))return false
  // Both reports use the same ordered rules. Preserve individual passing
  // checks even inside a group that already failed a different constraint.
  if(b.routes.some((r,i)=>{
    const old=a.routes[i]
    return r.issues.some(issue=>!old.issues.includes(issue))||
      (!old.directFailure&&r.directFailure)||(follows(old.directWalk)&&!follows(r.directWalk))||
      (follows(old.walk)&&!follows(r.walk))||
      (follows(old.flankWalk)&&!follows(r.flankWalk))
  }))return false
  return a.zones.every((z,i)=>z.rows.every((r,j)=>{
    const next=b.zones[i].rows[j]
    return (!r.ok||next.ok)&&(r.cost===null||next.cost!==null)
  }))&&a.resources.every((pair,i)=>pair.rows.every((r,j)=>{
    const next=b.resources[i].rows[j]
    return (!r.ok||next.ok)&&(r.left===null||next.left!==null)&&(r.right===null||next.right!==null)
  }))
}

/** Call only for the route and blocker chosen by the player. At most two
 * candidates: the closest translation to either side of the straight
 * corridor, shortest first. No unlocking, extraction or fallback deletion.
 * Return one replace to preview on the caller's session, or [] if unsafe. */
export function suggestRepair(site:Compiled,rules:PlayRules,routeId:string,blockerId:string):Op[]{
  const node=site.world.nodes.find(n=>n.id===blockerId)
  const ob=site.obstacles.find(o=>o.id===blockerId)
  const index=rules.routes.findIndex(r=>r.id===routeId)
  if(index<0||!node||!ob||node.locked||node.anchor||node.rest||node.rotation[0]||node.rotation[2])return []
  if(node.body.kind!=='prop'&&!(node.body.kind==='shape'&&['box','cylinder'].includes(node.body.shape)))return []
  if(site.world.nodes.some(n=>n.rest===node.id)||!supported(site,site.byId.get(node.id)!))return []
  if(rules.data.markers?.some(m=>'object' in m&&m.object===node.id))return []
  const before=evaluatePlaySpace(site,rules)
  const {directFailure,start,end}=before.routes[index]
  if(directFailure?.reason!=='obstacle'||directFailure.blocker!==node.id)return []
  const a=horizontal(start),b=horizontal(end),length=dist(a,b)
  if(length<=epsilon)return []
  const normal:XZ=[(a[1]-b[1])/length,(b[0]-a[0])/length]
  const offset=(ob.center[0]-a[0])*normal[0]+(ob.center[1]-a[1])*normal[1]
  const {radius}=traversalSchema.parse(rules.traversal??{})
  const required=Math.max(radius,(rules.routes[index].minWidth??0)/2)
  const side=projection(ob,normal,required)+epsilon
  const scratch=new Session(site.world)
  for(const shift of [side-offset,-side-offset].sort((x,y)=>Math.abs(x)-Math.abs(y))){
    const [x,y,z]=node.position
    const px=x+normal[0]*shift,pz=z+normal[1]*shift
    if(Math.max(Math.abs(px),Math.abs(pz))>site.world.terrain.span/2)continue
    const moved=relocate(site,node,{...node,position:[px,y,pz]})
    const op:Op={op:'replace',node:moved}
    const draft=scratch.propose([op])
    try{
      const next=compile(draft.world)
      if(!sameSamples(site,next)||!freeLanding(next,node.id))continue
      if(safeResult(before,evaluatePlaySpace(next,rules),index,radius))return [op]
    }finally{
      scratch.discard(draft.id)
    }
  }
  return []
}
