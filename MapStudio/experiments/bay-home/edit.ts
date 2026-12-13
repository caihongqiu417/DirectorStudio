/** Engine-independent group operations. Only the caller can approve a proposed change. */
import {arrangeOn,bounds,horizontal,makeId,nodeSchema,placeFootprint,rotate,type Session,type XZ,type Compiled,type Node,type Surface} from '../../sdk/index.js'
import {capture,isMiniGroup,miniSite,placeCard,stage,type Plan} from '../minisets/sdk.js'
import {checkDerivedChanges,dist,walk,walker,type XYZ} from '../../sdk/index.js'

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
/** Euclidean distance to a closed rectangle. Test crossings first, then the
 * two endpoint-to-box and four corner-to-segment distances, in metres. */
function segmentGap(p:XZ,q:XZ,w:number,d:number){
  const dx=q[0]-p[0],dz=q[1]-p[1],length2=dx*dx+dz*dz
  let a=0,b=1
  for(const k of [0,1]){
    const r=k===0?w:d,start=p[k],delta=q[k]-start
    if(Math.abs(delta)<1e-10){if(Math.abs(start)>r)a=2;continue}
    const lo=(-r-start)/delta,hi=(r-start)/delta
    a=Math.max(a,Math.min(lo,hi));b=Math.min(b,Math.max(lo,hi))
  }
  if(a<=b)return 0
  const gap=([x,z]:XZ)=>Math.hypot(Math.max(0,Math.abs(x)-w),Math.max(0,Math.abs(z)-d))
  let nearest=Math.min(gap(p),gap(q))
  if(length2>0)for(const u of [-w,w])for(const v of [-d,d]){
    const t=Math.max(0,Math.min(1,((u-p[0])*dx+(v-p[1])*dz)/length2))
    nearest=Math.min(nearest,Math.hypot(p[0]+t*dx-u,p[1]+t*dz-v))
  }
  return nearest
}
function clearOfLines(site:Compiled,items:Node[],gap:number,against?:string){
  for(const road of site.ground.roads.values()){
    if(!road.node.visible)continue
    if(against?road.node.id!==against:!['wall','fence','rail'].includes(road.route.use))continue
    const pts=road.curve.points
    for(const n of items){
      const pos=site.byId.get(n.id)!
      if(pos.body.kind==='light')continue
      const {width,depth}=placeFootprint(site,pos)
      const line=pts.map(p=>rotate([p[0]-pos.position[0],p[1]-pos.position[2]],-pos.rotation[1]))
      for(let i=1;i<line.length;i++){
        if(segmentGap(line[i-1],line[i],width/2,depth/2)<road.width/2+gap-1e-8)
          throw Error('与「'+road.node.name+'」间距不足，请换个方向。')
      }
    }
  }
}
function checkLines(session:Session,p:Plan,edge?:{id:string,gap:number}){
  const candidate=stage(session,p)
  try{
    const ids=new Set(p.ids)
    const site=miniSite(candidate.world),moved=candidate.world.nodes.filter(n=>ids.has(n.id))
    clearOfLines(site,moved,.002)
    // A tangent-only estimate could place a chair over a second bend.
    // Check all segments, allowing 1 cm for the piecewise approximation.
    if(edge)clearOfLines(site,moved,Math.max(0,edge.gap-.01),edge.id)
    return candidate
  }catch(e){session.discard(candidate.id);throw e}
}
/** Keep orientations. Project every footprint corner onto a local outward
 * normal and solve a single translation, then validate against actual curves. */
export function byEdge(session:Session,key:string,verified:ReadonlySet<string>=new Set(),gap=.15){
  if(session.preview)throw Error('请先确认或放弃当前预览。')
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
    if(Math.abs(nearest.distance-Math.abs(signed(target)))>.055)continue
    try{
      const p=move(site,selection,target,0,verified,'贴近「'+r.node.name+'」 · 预留 '+Math.round(gap*100)+' 厘米')
      return checkLines(session,p,{id:r.node.id,gap})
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
  if(session.preview)throw Error('请先确认或放弃当前预览。')
  const n=session.world.nodes.find(n=>n.id===id)
  if(!n||n.body.kind!=='path'||n.body.use!=='road')throw Error('请选择一段路。')
  return session.propose([{op:'replace',node:{...n,body:{...n.body,surface}}}],'重铺「'+n.name+'」')
}
/** Draw between two visible points. This deliberately does not reroute
 * the line behind the user's back. Width and length are metres. */
export function pavingLine(session:Session,start:XZ,end:XZ,width=.88,surface:Surface='paving'){
  if(session.preview)throw Error('请先确认或放弃当前预览。')
  const length=dist(start,end)
  if(!Number.isFinite(length+width)||width<walker.radius*2||length<width||length>session.world.terrain.span*2)
    throw Error('路要能容下一人，长度至少大于路宽。')
  const before=miniSite(session.world),id=makeId('lane')
  const p=session.propose([{op:'insert',node:{id,name:'新铺小路',
    body:{kind:'path',use:'road',points:[start,end],width,surface,border:false,curve:0}}}],
    '铺一段 '+length.toFixed(2)+' 米的小路')
  try{
    const after=miniSite(p.world),r=after.ground.roads.get(id)!
    const changed=checkDerivedChanges(before,after)
    if(changed.scatter.length||changed.moved.length)throw Error('会改变旁边的物件，请换个方向。')
    if(after.ground.streetMargin(r)<0)throw Error('小路超出了地图。')
    // Sample both verges to guard against a bank submerged on only one side.
    const count=Math.ceil(length/.16)
    for(let j=0;j<=count;j++)for(const side of [-width/2,0,width/2]){
      const point=r.curve.at(j/count,side).point
      const water=after.ground.waterAt(point)
      if(water!==null&&water>after.ground.height(point))throw Error('这段路会进水。')
    }
    for(const [a,b] of [[start,end],[end,start]]){
      const feet:XYZ=[a[0],after.ground.streetHeight(r,a),a[1]]
      const dest=walk(after,feet,b[0]-a[0],b[1]-a[1],width/2)
      if(dist(horizontal(dest),b)>.002)throw Error('有东西挡路，请换个落点。')
    }
    return p
  }catch(e){session.discard(p.id);throw e}
}
export function exchange(session:Session,id:string,asset:string){
  const site=miniSite(session.world),n=session.world.nodes.find(n=>n.id===id),to=site.library.get(asset)
  if(!n||n.body.kind!=='prop'||!to||!n.visible||n.anchor||n.group&&!isMiniGroup(n.group)||session.world.nodes.some(m=>m.rest===id))
    throw Error('请选择独立装饰，或没有承托其他物件的小物。')
  const node={...n,name:to.name,body:{...n.body,asset,variant:0,height:to.height}}
  return checkLines(session,{base:session.world,ops:[{op:'replace',node}],ids:[id],notes:[],label:'换成「'+to.name+'」'})
}
