/** Engine-independent group operations. Only the caller can approve a proposed change. */
import {arrangeOn,bounds,horizontal,makeId,nodeSchema,placeFootprint,rotate,type Session,type XZ,type Compiled,type Node,type Surface} from '../../sdk/index.js'
import {capture,isMiniGroup,miniSite,placeCard,stage,type Plan} from '../minisets/sdk.js'

function members(site:Compiled,key:string){
  if(!isMiniGroup(key))throw Error('请选择一组已确认的小物。')
  return site.world.nodes.filter(n=>n.group===key)
}
function lift(site:Compiled,key:string){
  const items=members(site,key)
  const card=capture(site,items.map(n=>n.id),'一起搬')
  const center=bounds(items.filter(n=>!n.rest).map(n=>horizontal(site.byId.get(n.id)!.position))).center
  return {card,center,items}
}
function move(site:Compiled,selection:ReturnType<typeof lift>,at:XZ,rotation:number,verified:ReadonlySet<string>,label:string):Plan{
  // placeCard resolves heights at the new feet. Keep original IDs, metadata
  // and local rest links so host selection and undo keep referring to them.
  const {card,items}=selection
  const next=placeCard(site,card,at,rotation,verified)
  const placed=next.ops.flatMap(p=>p.op==='insert'?[p.node]:[])
  if(placed.length!==items.length||placed.some((n,i)=>n.id!==next.ids[i]))throw Error('模型清单与选择不一致。')
  const ops:Plan['ops']=[]
  items.forEach((n,i)=>{
    if(n.rest)return
    const {position,rotation,snap}=placed[i]
    ops.push({op:'replace',node:{...n,position,rotation,snap}})
  })
  return {base:site.world,label,ops,ids:items.map(n=>n.id),notes:next.notes}
}
export function carry(session:Session,key:string,delta:XZ,degrees=0,verified:ReadonlySet<string>=new Set()){
  const site=miniSite(session.world),selection=lift(site,key),[x,z]=selection.center
  return checkLines(session,move(site,selection,[x+delta[0],z+delta[1]],degrees,verified,
    degrees?'整组转动 '+degrees+'°':'搬动 '+selection.items.length+' 件'))
}
function corners(site:Compiled,n:Node){
  const {width,depth}=placeFootprint(site,n)
  const result:XZ[]=[]
  for(const u of [-1,1])for(const v of [-1,1]){
    const [x,z]=rotate([u*width/2,v*depth/2],n.rotation[1])
    result.push([x+n.position[0],z+n.position[2]])
  }
  return result
}
/** Clip finite segments against padded rectangles in each object's local axes.
 * Conservative at corners. All margins are in metres. */
function clearOfLines(site:Compiled,items:Node[],gap:number){
  for(const road of site.ground.roads.values()){
    if(!road.node.visible||!['wall','fence','rail'].includes(road.route.use))continue
    const pts=road.curve.points
    for(const n of items){
      const pos=site.byId.get(n.id)!
      if(pos.body.kind==='light')continue
      const {width,depth}=placeFootprint(site,pos)
      const line=pts.map(p=>rotate([p[0]-pos.position[0],p[1]-pos.position[2]],-pos.rotation[1]))
      for(let i=1;i<line.length;i++){
        let a=0,b=1
        for(const k of [0,1]){
          const r=(k===0?width:depth)/2+road.width/2+gap
          const start=line[i-1][k],d=line[i][k]-start
          if(Math.abs(d)<1e-10){if(Math.abs(start)>r)a=2;continue}
          const lo=(-r-start)/d,hi=(r-start)/d
          a=Math.max(a,Math.min(lo,hi));b=Math.min(b,Math.max(lo,hi))
        }
        if(a<=b)throw Error('会碰到「'+road.node.name+'」，请换个方向。')
      }
    }
  }
}
function checkLines(session:Session,p:Plan){
  const candidate=stage(session,p)
  try{
    const ids=new Set(p.ids)
    clearOfLines(miniSite(candidate.world),candidate.world.nodes.filter(n=>ids.has(n.id)),.002)
    return candidate
  }catch(e){session.discard(candidate.id);throw e}
}
/** Keep orientations. Project every footprint corner onto a local outward
 * normal and solve a single translation, then validate against actual curves. */
export function byEdge(session:Session,key:string,verified:ReadonlySet<string>=new Set(),gap=.15){
  if(!Number.isFinite(gap)||gap<0)throw Error('间距需要是非负的米数。')
  const site=miniSite(session.world),selection=lift(site,key),{center,items}=selection
  const vertices=items.flatMap(n=>corners(site,site.byId.get(n.id)!))
  const edges=[...site.ground.roads.values()].filter(r=>r.node.visible&&['wall','fence','rail','road'].includes(r.route.use))
    .map(r=>({r,hit:r.curve.nearest(center)})).sort((a,b)=>a.hit.distance-b.hit.distance)
  let why='附近没有合适的路边或围栏。'
  for(const {r,hit} of edges.slice(0,6)){
    if(hit.distance>6||hit.distance<=r.width/2)continue
    const {point,right}=r.curve.at(hit.t)
    const signed=(p:XZ)=>(p[0]-point[0])*right[0]+(p[1]-point[1])*right[1]
    const sign=Math.sign(signed(center))
    const distance=Math.min(...vertices.map(p=>sign*signed(p)))-r.width/2
    const offset=(gap-distance)*sign
    const target:XZ=[center[0]+right[0]*offset,center[1]+right[1]*offset]
    const nearest=r.curve.nearest(target)
    if(Math.abs(nearest.distance-(r.width/2+gap+sign*signed(center)-distance-r.width/2))>.055)continue
    try{
      const p=move(site,selection,target,0,verified,'贴近「'+r.node.name+'」 · 预留 '+Math.round(gap*100)+' 厘米')
      return checkLines(session,p)
    }catch(e){why=e instanceof Error?e.message:why}
  }
  throw Error(why)
}
export function addToTop(session:Session,id:string,asset:string){
  const site=miniSite(session.world),parent=site.byId.get(id),a=site.library.get(asset)
  if(!parent||parent.locked||!a||parent.group&&!isMiniGroup(parent.group))throw Error('请选未锁定的独立台面或小组中的台面。')
  const piece=nodeSchema.parse({id:makeId('piece'),name:a.name,group:parent.group,body:{kind:'prop',asset,variant:0,solid:a.solid}})
  const [node]=arrangeOn(site,id,[piece])
  return stage(session,{base:session.world,ops:[{op:'insert',node}],ids:[node.id],label:'再放一件「'+a.name+'」',notes:[]})
}
export function pave(session:Session,id:string,surface:Surface){
  const n=session.world.nodes.find(n=>n.id===id)
  if(!n||n.body.kind!=='path'||n.body.use!=='road')throw Error('请选择一段路。')
  return session.propose([{op:'replace',node:{...n,body:{...n.body,surface}}}],'重铺「'+n.name+'」')
}
export function exchange(session:Session,id:string,asset:string){
  const site=miniSite(session.world),n=session.world.nodes.find(n=>n.id===id),to=site.library.get(asset)
  if(!n||n.body.kind!=='prop'||!to||!n.visible||n.anchor||n.group&&!isMiniGroup(n.group)||session.world.nodes.some(m=>m.rest===id))
    throw Error('请选择独立装饰，或没有承托其他物件的小物。')
  const node={...n,name:to.name,body:{...n.body,asset,variant:0,height:to.height}}
  return checkLines(session,{base:session.world,ops:[{op:'replace',node}],ids:[id],notes:[],label:'换成「'+to.name+'」'})
}
