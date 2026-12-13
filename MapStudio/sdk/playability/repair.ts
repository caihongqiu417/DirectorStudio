import {
  compile, dist, edgeDistance, epsilon, horizontal, inside, relocate, rotate, Session,
  traversalSchema, v3, walker, type Compiled, type Node, type Obstacle, type Op, type Road, type XYZ, type XZ,
} from '../index.js'
import { crosses, footprint } from '../layout.js'
import { obstacleSweep } from '../walk-segment.js'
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

// Bind the two markers as in paths mode, including explicit path markers.
// Other decks at a crossing and distant turns of the same road are unrelated.
function streetSection(site:Compiled,rules:PlayRules,row:PlayReport['routes'][number],ob:Obstacle,normal:XZ,step:number){
  const {ground}=site
  function station(id:string,p:XYZ){
    const marker=rules.data.markers?.find(m=>m.id===id)
    if(marker&&'path' in marker)return {road:ground.roads.get(marker.path),t:marker.t}
    const point=horizontal(p)
    let best:{road:Road,t:number,distance:number}|undefined
    for(const road of ground.decks){
      const hit=ground.deckAt(road,point)
      if(!hit||Math.abs(hit.y-p[1])>step||best&&best.distance<=hit.distance)continue
      best={road,t:hit.t,distance:hit.distance}
    }
    return best
  }
  const a=station(row.from,row.start),b=station(row.to,row.end)
  const road=a?.road
  if(!a||!b||!road||road!==b.road||road.route.use!=='road')return
  const lo=Math.min(a.t,b.t),hi=Math.max(a.t,b.t)
  const middle=ground.deckAt(road,ob.center,false)
  if(!middle||middle.t<=lo||middle.t>=hi)return
  const {curve}=road
  const points=[curve.at(lo).point]
  for(let i=0;i<curve.lengths.length;i++){
    const s=curve.lengths[i]
    if(s>=hi*curve.length)break
    if(s>lo*curve.length)points.push(curve.points[i])
  }
  points.push(curve.at(hi).point)
  // Restrict the test to a single street running along the player's line.
  let last=-Infinity
  for(const [x,z] of points){
    const dx=x-row.start[0],dz=z-row.start[2]
    const along=(dx*normal[1]-dz*normal[0])*Math.sign(b.t-a.t)
    if(along<last-epsilon||Math.abs(dx*normal[0]+dz*normal[1])>road.width/2)return
    last=along
  }
  return {points:points.map(p=>v3(p,ground.streetHeight(road,p))),reach:road.width/2}
}

function blocks(points:XYZ[],ob:Obstacle,height:number,radius:number){
  return points.some((p,i)=>i>0&&obstacleSweep(ob,points[i-1],p,height,radius))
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
 * corridor and its obstructed street, shortest first. No unlocking,
 * extraction or fallback deletion.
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
  const {radius,height,step}=traversalSchema.parse(rules.traversal??{})
  const required=Math.max(radius,(rules.routes[index].minWidth??0)/2)
  const side=projection(ob,normal,required)+epsilon
  const section=streetSection(site,rules,before.routes[index],ob,normal,step)
  const street=section&&blocks(section.points,ob,height,radius-epsilon)?section:undefined
  const shiftToSide=(sign:number)=>{
    const minimum=side-sign*offset
    if(!street)return sign*minimum
    // A monotone centreline cuts a convex footprint in one interval of
    // lateral translations. Its half-road strip gives a known clear bound.
    const [x,z]=ob.center
    const blocked=(d:number)=>blocks(street.points,{...ob,center:[x+normal[0]*sign*d,z+normal[1]*sign*d]},height,required)
    if(!blocked(minimum))return sign*minimum
    let low=minimum,high=minimum+street.reach
    while(high-low>epsilon){
      const mid=(low+high)/2
      if(mid===low||mid===high)break
      if(blocked(mid))low=mid
      else high=mid
    }
    return sign*(high+epsilon)
  }
  const scratch=new Session(site.world)
  for(const shift of [shiftToSide(1),shiftToSide(-1)].sort((x,y)=>Math.abs(x)-Math.abs(y))){
    const [x,y,z]=node.position
    const px=x+normal[0]*shift,pz=z+normal[1]*shift
    if(Math.max(Math.abs(px),Math.abs(pz))>site.world.terrain.span/2)continue
    const moved=relocate(site,node,{...node,position:[px,y,pz]})
    const op:Op={op:'replace',node:moved}
    const draft=scratch.propose([op])
    try{
      const next=compile(draft.world)
      if(!sameSamples(site,next)||!freeLanding(next,node.id))continue
      if(street&&blocks(street.points,next.obstacles.find(o=>o.id===node.id)!,height,required))continue
      if(safeResult(before,evaluatePlaySpace(next,rules),index,radius))return [op]
    }finally{
      scratch.discard(draft.id)
    }
  }
  return []
}
