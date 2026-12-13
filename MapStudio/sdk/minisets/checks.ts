import type {Compiled} from '../compiler.js'
import type {Node,XZ} from '../model.js'
import {AssemblyBook} from '../assembly-query.js'
import {checkDerivedChanges} from '../derived-changes.js'
import {horizontal,rotate} from '../geometry.js'
import {crosses,type Footprint} from '../layout.js'
import {placeFootprint} from '../placement.js'
import type {Session} from '../session.js'
import {contact,miniSite,requireThat,type Plan} from './site.js'

type Box=Footprint&{id:string,low:number,high:number}
export function volume(site:Compiled,n:Node):Box{
  const size=placeFootprint(site,n)
  return {id:n.id,center:horizontal(n.position),half:[size.width/2,size.depth/2],
    low:n.position[1]+size.low,high:n.position[1]+size.high,yaw:n.rotation[1],entry:0}
}
function points(b:Box):XZ[]{
  const [w,d]=b.half, [x,z]=b.center
  return [b.center,...([[w,d],[w,-d],[-w,d],[-w,-d],[w,0],[-w,0],[0,d],[0,-d]] as XZ[])
    .map(q=>rotate(q,b.yaw)).map(([u,v]):XZ=>[x+u,z+v])]
}
function overlap(a:Box,b:Box){
  return Math.min(a.high,b.high)-Math.max(a.low,b.low)>contact&&
    crosses({...a,half:[Math.max(0,a.half[0]-1e-8),Math.max(0,a.half[1]-1e-8)]},b)
}

export function support(before:Compiled,n:Node,box:Box){
  const boundary=before.world.terrain.span/2
  for(const p of points(box)){
    requireThat(p.every(q=>Math.abs(q)<=boundary),'「'+n.name+'」超出地图边缘。')
    if(n.body.kind==='light')continue
    const water=before.ground.waterAt(p)
    requireThat(water===null||water<=n.position[1]+contact,'「'+n.name+'」会被水淹没。')
    // walkSpace starts from terrain height, then tests treads and decks.
    const {floor,ceiling}=before.ground.walkSpace(p,n.position[1],.025)
    requireThat(floor<=n.position[1]+.025&&ceiling>=box.high-contact,
      '「'+n.name+'」在这里会穿过地面或上方结构，请换个落点。')
    if(!n.rest&&n.snap==='surface')requireThat(n.position[1]-floor<=.04+contact,
      '「'+n.name+'」一侧会悬空超过 4 厘米，请换更平的位置。')
    for(const section of before.sections??[])requireThat(!section.at(p).some(b=>
      b.low<box.high-contact&&b.high>box.low+contact),'这里与拼装零件相交。')
  }
}

/** Check the actual compiled candidate, including non-solid props. Only a
 * parent and its own descendants can share a support envelope. */
function inspect(before:Compiled,after:Compiled,ids:string[]){
  const moved=new Set(ids)
  const fixed:Box[]=before.obstacles.filter(o=>!moved.has(o.id)).map(o=>({...o,entry:0}))
  for(const n of before.objects)if(!moved.has(n.id)&&n.body.kind==='prop'&&!n.body.solid)fixed.push(volume(before,n))
  const placed:Box[]=[]
  const ancestor=(a:string,b:string)=>{
    let n=after.byId.get(a)
    while(n?.rest){if(n.rest===b)return true;n=after.byId.get(n.rest)}
    return false
  }
  for(const id of ids){
    const n=after.byId.get(id)
    requireThat(n,'找不到预览里的物品。')
    const box=volume(after,n)
    // A proposal may level terrain and move its occupants in one transaction.
    // The support surface and the placed object must come from the same world.
    support(after,n,box)
    if(n.body.kind==='light')continue
    const other=[...fixed,...placed].find(b=>overlap(box,b)&&!ancestor(id,b.id)&&!ancestor(b.id,id))
    requireThat(!other,'「'+n.name+'」和「'+(before.byId.get(other?.id??'')??after.byId.get(other?.id??''))?.name+'」挤在一起了。')
    placed.push(box)
  }
}

/** Bind the proposal to the immutable head. Do not replace another tool's
 * pending review. Validation errors roll back only our own proposal. */
export function stage(session:Session,p:Plan,manifest?:unknown){
  requireThat(!session.preview,'请先确认或放弃当前预览。')
  requireThat(p.base===session.world,'工程已变化，请重新预览。')
  requireThat(p.assembly===JSON.stringify(manifest),'拼装记录已变化，请用同一份工程重新预览。')
  if(manifest===undefined)requireThat(!session.world.nodes.some(n=>n.group.startsWith('拼造型 ')||
    /^asm_[a-z0-9]{16}_/.test(n.id)),'请带上原工程的拼装记录再试。')
  const before=miniSite(session.world,manifest)
  // Run the specialist's doorway and manifest validation without disturbing
  // its history or adopting its temporary Session.
  if(manifest!==undefined){
    const probe=new AssemblyBook(session.world,manifest)
    probe.session.discard(probe.stage(p.ops,p.label).id)
  }
  const review=session.propose(p.ops,p.label)
  try{
    const after=miniSite(review.world,manifest)
    const changes=checkDerivedChanges(before,after)
    requireThat(!changes.scatter.length&&!changes.moved.some(id=>!p.ids.includes(id)),
      '这会改变选区外的物件或散布，请另选位置。')
    const physical=p.ops.some(o=>o.op==='insert'||o.op==='replace'&&
      JSON.stringify({...before.world.nodes.find(n=>n.id===o.node.id),group:o.node.group})!==JSON.stringify(o.node))
    if(physical)inspect(before,after,p.ids)
    return review
  }catch(e){session.discard(review.id);throw e}
}
