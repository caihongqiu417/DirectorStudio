import type {Compiled} from '../compiler.js'
import {boundary,touches} from '../corridor.js'
import {checkDerivedChanges} from '../derived-changes.js'
import {bounds,clamp,horizontal,inside,rect,rotate,worldXZ} from '../geometry.js'
import {walker} from '../land.js'
import {bridgeExtent} from '../landform/bridge.js'
import {crosses} from '../layout.js'
import {makeId,type Node,type XZ} from '../model.js'
import {roadImpact} from '../road-impact.js'
import {Session,type Op} from '../session.js'
import {entrySlabs} from '../structure.js'
import {kerbHalfWidth} from '../streets.js'
import {terrainGrid} from '../terrain-grid.js'
import {captureIds} from './card.js'
import {volume,support} from './checks.js'
import {contact,miniSite,plan,requireThat,type Plan} from './site.js'

type Box=ReturnType<typeof volume>
const corners=(box:Box)=>rect([0,0],2*box.half[0],2*box.half[1]).map(point=>{
  const [u,v]=rotate(point,box.yaw)
  return [box.center[0]+u,box.center[1]+v] as XZ
})

// Guard the complete transition, including objects entirely inside it
// and thin lines that pass between height samples.
function guard(site:Compiled,area:XZ[],selected:Set<string>){
  const work={edges:0,error:'附近的轮廓太复杂，请缩小整平范围。'}
  function overlaps(points:XZ[],radius=0,closed=true){
    if(inside(points[0],area)||closed&&inside(area[0],points))return true
    const edge=boundary(points,radius,closed)
    return area.some((a,i)=>touches(a,area[(i+1)%area.length],edge,0,work))
  }
  for(const {curve,width,route,node} of site.ground.roads.values()){
    // Match the full blend zone of the graded roadbed or riverbank.
    let radius=width/2+kerbHalfWidth
    if(route.use==='river')radius=width*.74
    if(route.use==='bridge')radius=bridgeExtent(width)
    if(route.gradeLimit!==undefined)radius+=clamp(width+.4,2.4,12)
    requireThat(!overlaps(curve.points,radius,false),'整平会碰到「'+node.name+'」的路线或边坡。')
  }
  for(const n of site.world.nodes){
    const b=n.body
    if(b.kind==='patch'||b.kind==='scatter'&&n.locked){
      const outline=b.area.map(p=>worldXZ(n,p))
      requireThat(!overlaps(outline),'这里有「'+n.name+'」的地面笔迹或保护范围。')
    }
    if(b.kind==='building'){
      const placed=site.byId.get(n.id)??{...n,...site.ground.groundPose(n)}
      const [sx,,sz]=n.scale
      // Ground blends foundations over a 2.2 metre shoulder in local
      // footprint axes. Include the front steps and any rear exit.
      for(const slab of entrySlabs(b)){
        const outline=rect([0,slab.z],slab.width+4.4/sx,slab.depth+4.4/sz)
        requireThat(!overlaps(outline.map(p=>worldXZ(placed,p))),'这里离「'+n.name+'」的地基或台阶太近。')
      }
    }
  }
  function avoid(n:Node){
    if(selected.has(n.id)||n.body.kind==='building'||n.body.kind==='path'||n.body.kind==='patch')return
    requireThat(!overlaps(corners(volume(site,n))),'整平会碰到旁边的「'+n.name+'」。')
  }
  for(const n of site.objects)avoid(n)
  // Hidden pieces still own their space and may be made visible later.
  for(const n of site.world.nodes)if(!site.byId.has(n.id)&&['prop','shape','light'].includes(n.body.kind))
    avoid({...n,...site.ground.groundPose(n)})
}

function connected(boxes:Box[],margin:number){
  // Never turn disjoint selections into a large platform between them.
  const expanded=boxes.map(b=>({...b,half:[b.half[0]+margin,b.half[1]+margin] as XZ}))
  const reached=new Set([expanded[0]])
  for(const a of reached)for(const b of expanded)if(!reached.has(b)&&crosses(a,b))reached.add(b)
  return reached.size===expanded.length
}

function surface(site:Compiled,roots:Node[],ids:Set<string>){
  const {ground,world:{terrain:{span}}}=site
  const boxes=roots.map(n=>volume(site,n))
  const boundsXZ=bounds(boxes.flatMap(corners))
  // Enclose every vertex of every touched triangle. At very coarse
  // resolutions one piece could otherwise level an entire clearing.
  const {pitch,index,at}=terrainGrid(span)
  requireThat(pitch<=Math.max(walker.step,boundsXZ.width,boundsXZ.depth),
    '这里的地面格子比整组物件还大，请先缩小地图或选择更大一组。')
  const lo=(x:number)=>Math.floor(index(x))
  const hi=(x:number)=>Math.ceil(index(x))
  const x0=lo(boundsXZ.left),x1=hi(boundsXZ.right),z0=lo(boundsXZ.top),z1=hi(boundsXZ.bottom)
  requireThat(connected(boxes,pitch),'物件离得太远，请分开整平脚下。')
  const plateau=rect([(at(x0)+at(x1))/2,(at(z0)+at(z1))/2],at(x1)-at(x0),at(z1)-at(z0))
  const samples:XZ[]=boxes.flatMap(b=>[b.center,...corners(b)])
  for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++)samples.push([at(i),at(j)])
  let low=Infinity,high=-Infinity
  for(const p of samples){
    const h=ground.height(p)
    low=Math.min(low,h);high=Math.max(high,h)
  }
  // The midpoint minimises the largest vertical change at these samples.
  const amount=(low+high)/2,lift=(high-low)/2
  requireThat(lift<=walker.step,'这里的落差太大，请选更平的地方。')
  // Smoothstep reaches 1.5 times the mean grade. Preserve at least one
  // grid spacing for the shoulder and keep its added slope under 35°.
  const transition=1.5*lift/Math.tan(35*Math.PI/180)
  const fade=pitch*Math.max(1,Math.ceil(transition/pitch))
  const b=bounds(plateau),area=rect(b.center,b.width+2*fade,b.depth+2*fade)
  requireThat(area.every(([x,z])=>Math.max(Math.abs(x),Math.abs(z))<=span/2),'整平范围超出地图边缘。')
  guard(site,area,ids)
  requireThat(samples.every(p=>{
    const water=ground.waterAt(p)
    return water===null||water<=Math.min(ground.height(p),amount)
  }),'脚下有水，请选一块干地。')
  return {amount,area,fade,samples,lift}
}

/** Preview a native level stroke underneath a connected ground arrangement.
 * Stage on the current Session with propose(plan.ops, plan.label). Support
 * must be checked on the proposed terrain, not against the old slope. */
export function levelSet(site:Compiled,selection:readonly string[]):Plan{
  const ids=captureIds(site,selection),selected=new Set(ids)
  const roots=site.world.nodes.filter(n=>selected.has(n.id)&&!n.rest)
  requireThat(roots.length>0,'请选放在地面上的物件。')
  for(const n of roots){
    requireThat(n.snap==='surface'&&n.body.kind!=='light'&&!n.rotation[0]&&!n.rotation[2]&&
      Math.abs(n.position[1])<=walker.step,'「'+n.name+'」没有平放在地面上。')
    const p=horizontal(n.position),y=site.ground.height(p)
    requireThat(Math.abs(site.ground.floor(p,y,walker.step)-y)<=contact,'「'+n.name+'」脚下还有台面或道路。')
  }
  const {amount,area,fade,samples,lift}=surface(site,roots,selected)
  const ops:Op[]=[]
  if(lift>1e-8)ops.push({op:'insert',node:{id:makeId('pad'),name:'整平脚下',snap:'absolute',
    body:{kind:'patch',mode:'level',amount,area,fade}}})
  for(const n of roots){
    const [x,y,z]=n.position
    if(y!==0)ops.push({op:'replace',node:{...n,position:[x,0,z]}})
  }
  requireThat(ops.length,'脚下已经平整。')
  const boundsXZ=bounds(area)
  const notes=['整平 '+roots.length+' 件物品脚下的地面，连同边缘约 '+boundsXZ.width.toFixed(2)+' × '+boundsXZ.depth.toFixed(2)+' 米。']
  const result=plan(site,ops,ids,'整平脚下',notes)
  const session=new Session(site.world)
  const preview=session.propose(ops,result.label)
  const after=miniSite(preview.world,result.assembly===undefined?undefined:JSON.parse(result.assembly))
  const changes=checkDerivedChanges(site,after)
  requireThat(!changes.scatter.length&&changes.moved.every(id=>selected.has(id)),
    '这会改变未选择的物件或植物，请换个位置。')
  requireThat(!roadImpact(site.world,after.world)?.reports.size,'整平会改变附近的路面，请换个位置。')
  requireThat(samples.every(p=>Math.abs(after.ground.height(p)-amount)<1e-6),
    '脚下还有别的地面起伏，请换个位置。')
  const seated:Box[]=[]
  for(const id of ids){
    const n=after.byId.get(id)!
    const box=volume(after,n)
    support(after,n,box)
    if(!n.rest){
      requireThat(!seated.some(other=>crosses(box,other)),'整平后「'+n.name+'」会和同组物件挤在一起。')
      seated.push(box)
    }
  }
  session.discard(preview.id)
  return result
}
