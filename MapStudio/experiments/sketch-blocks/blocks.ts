import {
  AssemblyBook,add,buildAssembly,check,dot,inspectAssembly,reviseAssembly,worldPoints,
  type AssemblyResult,type Recipe,
} from '../../sdk/assembly-query.js'
import {
  bounds,buildNavigation,clamp,deg,dist,horizontal,inside,makeId,mid,nodeSchema,opening,
  patternStations,polygonArea,rect,replayWalk,rotate,v3,worldXZ,
  type Compiled,type Node,type Op,type World,type XZ,
} from '../../sdk/index.js'
import {fit} from './ink.js'
import {canCover,fitEave,makeRoof,names,owner,roofChanges,roofOf,RoofBook,standard,type Roof} from './roof.js'
import {bevel} from './bevel.js'
import {courtDoors} from './court.js'
import {indexedSite} from './floor-index.js'
import {stairTrips} from './stair-walk.js'

type Payload=AssemblyResult|Op[]
type Manifest=ReturnType<AssemblyBook['save']>['manifest']
export type Draft={roof?:Roof|null,title:string,detail:string,id:string,points:XZ[],closed:boolean,value:Payload}
export type Door={point:XZ,normal:XZ,width:number,height:number,run:number}
export function doorways(site:Compiled,selected:Recipe|Node):Door[]{
  if('sketch' in selected)return [...inspectAssembly(site,selected).passages.map(d=>({...d,run:1+selected.parameters.thickness/2})),
    ...courtDoors(site.world.nodes,selected.id)]
  const n=site.byId.get(selected.id),b=n?.body
  if(!n||b?.kind!=='building'||b.entry==='closed')return []
  const door=opening(b)
  return (b.entry==='through'?[1,-1]:[1]).map(sign=>({
    point:worldXZ(n,[0,sign*b.depth/2]),normal:rotate([0,sign],n.rotation[1]),
    width:door.clear*n.scale[0],height:door.clearance*n.scale[1],run:Math.min(1.14,b.depth*n.scale[2]*.42),
  }))
}

// Disallow a slide off a jamb being counted as passage. Include both end
// stations and replay the network's samples with the viewport walker.
export function testDoor(site:Compiled,d:Door,height=1.75,radius=.28){
  const a=add(d.point,d.normal,-d.run),b=add(d.point,d.normal,d.run)
  const rules={mode:'links' as const,resolution:.08,height,radius}
  const graph=buildNavigation(site,{worldId:site.world.id,markers:[{id:'a',at:a},{id:'b',at:b}],
    links:[{id:'door',from:'a',to:'b',twoWay:true}]},rules)
  const routes=[graph.route('a','b'),graph.route('b','a')]
  const errors=routes.map(r=>r?replayWalk(site,r,rules).maxError??Infinity:Infinity)
  return {routes,errors,samples:graph.samples,pass:errors.every(e=>e<1e-5),reasons:graph.rejections}
}

function shape(title:string,res:AssemblyResult):Draft{
  const {sketch,parameters:p,id}=res.recipe
  const note=res.feedback.filter(f=>f.kind==='warning').map(f=>f.text).join(' ')
  const detail=(sketch.closed?'闭合':'敞开')+' · '+sketch.points.length+' 个点 · '+res.length.toFixed(1)+' 米'+
    (p.openings.length?' · '+p.openings.length+' 道门':'')+(note?' '+note:'')
  return {title,detail,id,points:worldPoints(res.recipe),closed:sketch.closed,value:res}
}
function single(title:string,n:Node,insert:boolean,placed=n):Draft{
  const b=n.body
  check(b.kind==='building'||b.kind==='shape','只可修改形体或建筑。')
  const points=(b.kind==='shape'&&b.area||rect([0,0],b.width,b.depth)).map(p=>worldXZ(placed,p))
  const detail=b.width.toFixed(1)+' × '+b.depth.toFixed(1)+' 米'+(b.kind==='building'?' · '+({front:'前门',through:'前后门',closed:'封闭'})[b.entry]:'')
  return {title,detail,id:n.id,points,closed:true,value:[{op:insert?'insert':'replace',node:n}]}
}

// A rectangular building is an extra interpretation only when a rotating
// bounding box closely agrees with the original footprint. No axis snapping.
function house(points:XZ[],h:number){
  const boxes=points.map((a,i)=>{
    const [dx,dz]=add(points[(i+1)%points.length],a,-1)
    const yaw=-Math.atan2(dz,dx)/deg
    const box=bounds(points.map(p=>rotate(p,-yaw)))
    return {...box,yaw,area:box.width*box.depth}
  })
  const box=boxes.sort((a,b)=>a.area-b.area)[0]
  const {width,depth,yaw}=box
  if(polygonArea(points)<.91*box.area||Math.min(width,depth)<3||h<2.7||h>18)return
  const n=nodeSchema.parse({id:makeId('block'),position:v3(rotate(box.center,yaw)),rotation:[0,yaw,0],
    name:'草图建筑',body:{kind:'building',frame:'portal',roof:'gable',width,depth,entry:'through',floorHeight:h}})
  return single('拉齐成房',n,true)
}

/** Generate alternatives from one connected trace, without staging them.
 * Open ends remain open unless the candidate explicitly says it closes a gap. */
function suggestChain(site:Compiled,strokes:XZ[][],pixelM:number,h:number){
  const contour=fit(strokes,pixelM),{closed,maybe}=contour
  const {points,notice}=bevel(contour.points,closed,.24)
  const options:Draft[]=[],issues:string[]=[]
  if(notice)issues.push(notice)
  function attempt(title:string,fn:()=>Draft|undefined){
    try{const d=fn();if(d)options.push(d)}
    catch(e){issues.push(title+' · '+(e as Error).message)}
  }
  const build=(title:string,kind:'wall'|'corridor'|'solid',close=closed)=>{
    if(close&&!closed)patternStations(points,true,3,'inward')
    const corridor=kind==='corridor'
    const res=buildAssembly(site,{points,closed:close},{kind,height:h,thickness:corridor?.16:.24,
      roof:corridor,width:1.8,lift:corridor?.09:0})
    return shape(title,res)
  }
  if(closed||maybe){
    const title=closed?'围墙留门':'补口留门'
    attempt(title,()=>{
      if(!closed)patternStations(points,true,3,'inward')
      const edges=points.map((a,i)=>({i,length:dist(a,points[(i+1)%points.length])})).sort((a,b)=>b.length-a.length)
      let reason='墙段过短，不能自动留门。'
      for(const {i,length} of edges.slice(0,5)){
        if(length<1.55)break
        try{
          const res=buildAssembly(site,{points,closed:true},{kind:'wall',height:h,thickness:.24,roof:false,
            openings:[{edge:'p'+i,t:.5,width:Math.min(1.6,length-.75),height:Math.min(2.3,h-.1)}]})
          const eave=fitEave(res.recipe,site.world.terrain.span)
          if(eave!==standard.eave)issues.push('已缩短出檐到 '+Math.round(eave*100)+' 厘米，避开狭窄处。')
          return {...shape(title,res),roof:{...standard,eave}}
        }catch(e){reason=(e as Error).message}
      }
      throw Error(reason)
    })
  }
  attempt(closed?'连续围墙':'沿线立墙',()=>build(closed?'连续围墙':'沿线立墙','wall'))
  if(closed){
    attempt('拉齐成房',()=>house(points,h))
    if(options.length<3)attempt('拉成实体',()=>build('拉成实体','solid'))
  }else attempt('沿线搭廊',()=>build('沿线搭廊','corridor'))
  check(options.length,issues.join(' / ')||'请检查轮廓。')
  return {contour,options,issues}
}

/** Two nested rings may mean an opening or another storey. Decide by
 * containment in the same ground frame. Never bridge the gap as a wall. */
export function suggest(site:Compiled,strokes:XZ[][],pixelM=.02,h=3.2){
  if(strokes.length<2||strokes.length>32||strokes.flat().length>8192)
    return suggestChain(site,strokes,pixelM,h)
  const rings:{strokes:XZ[][],points:XZ[],area:number}[]=[],partial:XZ[][]=[]
  for(const stroke of strokes){
    try{
      const c=fit([stroke],pixelM)
      if(c.closed){rings.push({strokes:[stroke],points:c.points,area:polygonArea(c.points)});continue}
    }catch{/* try the connected chain */}
    partial.push(stroke)
  }
  if(!rings.length)return suggestChain(site,strokes,pixelM,h)
  if(partial.length){
    const c=fit(partial,pixelM)
    if(!c.closed)return suggestChain(site,strokes,pixelM,h)
    rings.push({strokes:partial,points:c.points,area:polygonArea(c.points)})
  }
  rings.sort((a,b)=>b.area-a.area)
  const [outer,...children]=rings
  check(children.length<=12,'一次最多画 12 圈内院或上层。')
  check(children.every(c=>c.points.every(p=>inside(p,outer.points))),'两栋房子请分开确认。画内院或上层时，内圈要围在外墙里。')
  const base=suggestChain(site,outer.strokes,pixelM,h),options:Draft[]=[],issues=[...base.issues]
  const inner=children.map(c=>{
    const b=bevel(c.points,true,.24)
    if(b.notice)issues.push(b.notice)
    return b.points
  })
  for(const [title,mode] of [['留内院','hip'],['向上加盖','mass'],['平顶留院','flat']] as const){
    try{
      const shell=suggestChain(site,outer.strokes,pixelM,h).options.find(d=>d.roof)
      check(shell?.roof&&!Array.isArray(shell.value),'外墙没有合适的入口。')
      const r=shell.value.recipe,s=r.sketch
      const holes=inner.map(loop=>loop.map(p=>rotate(add(p,horizontal(s.origin),-1),-s.yaw).map(x=>+x.toFixed(5)) as XZ))
      const roof:Roof=mode==='mass'?{...shell.roof,kind:'flat',masses:holes.map(points=>({points,height:4.2,kind:'hip',stairs:'auto'}))}:
        {...shell.roof,kind:mode,holes}
      try{makeRoof(r,roof,site.world.terrain.span)}
      catch(e){
        if(!roof.masses||!(e instanceof Error)||!/楼梯|梯井|梯口/.test(e.message))throw e
        for(const m of roof.masses)delete m.stairs
        makeRoof(r,roof,site.world.terrain.span)
        issues.push(e.message)
      }
      const detail=mode==='mass'?holes.length+' 块上层 · '+(roof.masses?.[0].stairs?'自动配梯':'实心白模'):holes.length+' 座内院 · '+names[mode]
      options.push({...shell,title,detail,roof})
    }catch(e){issues.push(title+' · '+(e as Error).message)}
  }
  check(options.length,issues.join(' / '))
  return {contour:base.contour,options,issues}
}

export function wallEdge(r:Recipe,a:XZ,b:XZ){
  check(r.parameters.kind==='wall','请选一段墙留口。')
  const pts=worldPoints(r),center=mid(a,b)
  const hits=pts.slice(0,r.sketch.closed?pts.length:-1).map((p,i)=>{
    const q=pts[(i+1)%pts.length],axis=add(q,p,-1),length=dist(p,q)
    const at=(x:XZ)=>dot(add(x,p,-1),axis)/length
    const t=clamp(at(center)/length),width=Math.abs(at(a)-at(b))
    return {edge:r.sketch.keys[i],t,width,distance:dist(center,mid(p,q,t))}
  }).sort((x,y)=>x.distance-y.distance)
  const hit=hits[0]
  check(hit.distance<=r.parameters.thickness/2+.38,'请贴着要开门的墙面横划。')
  check(hit.width>.58&&hit.width<=30,'请沿墙横划，净宽要大于 0.58 米且不超过 30 米。')
  return hit
}

export function cut(site:Compiled,r:Recipe,a:XZ,b:XZ,hitId?:string){
  const {edge,t,width}=wallEdge(r,a,b)
  if(hitId){
    const piece=Object.values(inspectAssembly(site,r).children).find(m=>m.id===hitId)
    check(piece?.edge===edge,'笔迹跨过了转角，请在同一面墙上划门。')
  }
  const openings=r.parameters.openings.filter(o=>o.edge!==edge)
  const previous=r.parameters.openings.find(o=>o.edge===edge)
  openings.push({edge,t,width:+width.toFixed(3),height:previous?.height??Math.min(2.3,r.parameters.height-.1)})
  return shape(previous?'移动或改宽门洞':'再开一道门',reviseAssembly(site,r,{parameters:{openings}}))
}

/** Keep stable vertex keys. For a closed outline replace only the edge
 * between the two highlighted neighbours. A keyed door must never migrate. */
export function extend(site:Compiled,r:Recipe,line:XZ[],pixelM=.02){
  const s=r.sketch,pts=worldPoints(r),keys=[...s.keys]
  const ink=fit([line],pixelM)
  check(!ink.closed,'接画时，请从一个角拖到另一个位置。')
  const fresh=[...ink.points],n=pts.length
  const snap=Math.min(1,Math.max(.32,pixelM*13))
  const near=(p:XZ)=>pts.reduce((i,q,k)=>dist(p,q)<=(i<0?snap:dist(p,pts[i]))?k:i,-1)
  let i=near(fresh[0]),j=near(fresh.at(-1)!)
  let count=0
  const key=()=>{while(keys.includes('v'+count))count++;return 'v'+count++}
  let closed=s.closed
  if(s.closed){
    if(j>=0&&(j+1)%n===i){fresh.reverse();[i,j]=[j,i]}
    check(i>=0&&j===(i+1)%n,'请沿同一条边，从一个角画到相邻的角。')
    check(!r.parameters.openings.some(o=>o.edge===keys[i]),'这段已有门，请沿另一条边接画。')
    const middle=fresh.slice(1,-1)
    check(middle.length,'请在两个角之间画出新转折。')
    pts.splice(i+1,0,...middle);keys.splice(i+1,0,...middle.map(key))
  }else{
    if(i!==0&&i!==n-1){fresh.reverse();[i,j]=[j,i]}
    check(i===0||i===n-1,'请从线的任意一端接着画。')
    closed=j===n-1-i
    const more=fresh.slice(1,closed?-1:undefined)
    if(i===0){pts.unshift(...more.reverse());keys.unshift(...more.map(key))}
    else{pts.push(...more);keys.push(...more.map(key))}
  }
  if(closed)patternStations(pts,true,3,'inward')
  const edited=bevel(pts,closed,r.parameters.thickness)
  const points=edited.points.map(p=>rotate(add(p,horizontal(s.origin),-1),-s.yaw))
  const ids=edited.sources.map(i=>{
    if(i>=0)return keys[i]
    const id=key();keys.push(id);return id
  })
  const d=shape('顺着轮廓接画',reviseAssembly(site,r,{sketch:{points,keys:ids,closed}}))
  if(edited.notice)d.detail+=' '+edited.notice
  return d
}

/** Draw in the parent sketch frame, including when it has been moved or rotated. */
export function inset(r:Recipe,line:XZ[],pixelM=.02){
  const c=fit([line],pixelM)
  check(c.closed,'需要围成一圈，请把最后一笔接回起点。')
  const b=bevel(c.points,true,r.parameters.thickness)
  const points=b.points.map(p=>rotate(add(p,horizontal(r.sketch.origin),-1),-r.sketch.yaw)
    .map(x=>+x.toFixed(5)) as XZ)
  return {points,notice:b.notice}
}

export function resize(site:Compiled,target:Recipe|Node,h:number){
  check(h>=.1&&h<=40,'高度范围为 0.1 至 40 米。')
  if('sketch' in target)return shape('调整层高',reviseAssembly(site,target,{parameters:{height:h}}))
  const b=target.body
  check(b.kind==='shape'||b.kind==='building','请先点选白模。')
  const body=b.kind==='shape'?{...b,height:h}:{...b,floorHeight:h}
  return single('调整高度',{...target,body},false,site.byId.get(target.id))
}

export type NativeRoof='hip'|'gable'|'flat'|'swept'|'spire'|'terrace'|'open'
export function coverBuilding(site:Compiled,target:Node,kind:NativeRoof){
  const b=target.body
  check(b.kind==='building','请先选中一栋建筑。')
  return single(kind==='open'?'移除屋顶':names[kind],{...target,body:{...b,roof:kind}},false,site.byId.get(target.id))
}
export function cover(r:Recipe,roof:Roof|null):Draft{
  check(canCover(r),'请先把墙围起来。')
  return {title:roof?names[roof.kind]:'移除屋顶',id:r.id,detail:'墙体与门洞保留',
    points:worldPoints(r),closed:true,value:[],roof}
}
export type Snapshot={site:Compiled,manifest:Manifest}
export function findPart(view:Snapshot,id:string){
  return view.manifest.recipes.find(r=>r.id===id||r.id===owner(view.site.byId.get(id))||view.site.byId.get(id)?.group==='拼造型 '+r.id)??
    view.site.world.nodes.find(n=>n.id===id)
}
export function checkDoors(view:Snapshot,id:string){
  const selected=findPart(view,id)
  return selected?doorways(view.site,selected).map(door=>({door,test:testDoor(view.site,door)})):[]
}

/** One live Session. Rebuild edits of a draft against the last confirmed
 * head. The solver needs the draft geometry to interpret the next stroke. */
export class Desk{
  readonly book:AssemblyBook
  private previous?:{id:string,value:Payload,label:string,view:Snapshot}
  private views=new WeakMap<World,Snapshot>()
  constructor(world:World,manifest?:unknown){
    this.book=new RoofBook(world,manifest)
    this.views.set(this.session.world,{site:indexedSite(this.book),manifest:this.book.save().manifest})
  }
  get session(){return this.book.session}
  get original(){return this.views.get(this.session.world)!}
  get preview(){return this.views.get(this.session.preview?.world??this.session.world)!}
  stage(d:Draft){
    const before=this.original
    let value=d.value
    const current=this.session.preview
    if(current&&current.mode!=='edit')throw Error('请先处理撤销或重做。')
    const prior=before.manifest.recipes.find(r=>r.id===d.id)
    const pending=this.preview.manifest.recipes.find(r=>r.id===d.id)
    const old=this.previous
    if(Array.isArray(value)&&!value.length&&current&&old?.id===current.id&&!Array.isArray(old.value)&&old.value.recipe.id===d.id)
      value=old.value
    if(!Array.isArray(value)){
      if(prior){
        const {parameters,sketch}=value.recipe
        value=reviseAssembly(before.site,prior,{parameters,sketch})
      }else value={...value,ops:value.nodes.map(node=>({op:'insert',node}))}
    }else if(!before.site.byId.has(d.id)){
      const op=value[0]
      if(op?.op==='replace')value=[{op:'insert',node:op.node}]
    }
    const recipe=Array.isArray(value)?prior:value.recipe
    if(recipe&&canCover(recipe)){
      const head=before.site.world
      const spec=d.roof===undefined?roofOf(pending?this.preview.site.world:head,d.id):d.roof
      const extra=roofChanges(head,recipe,spec)
      if(Array.isArray(value))value=[...value,...extra]
      else value={...value,ops:[...value.ops,...extra]}
    }
    check(!Array.isArray(value)||value.length,'已经是这个屋顶。')
    let proposal
    try{
      proposal=this.book.stage(value,d.title)
      const manifest=structuredClone(before.manifest)
      if(!Array.isArray(value)){
        const index=manifest.recipes.findIndex(r=>r.id===d.id)
        if(index===-1)manifest.recipes.push(value.recipe)
        else manifest.recipes[index]=value.recipe
      }
      const live=new Set(proposal.world.nodes.map(n=>n.id))
      manifest.loose=manifest.loose.filter(n=>live.has(n.id))
      const temporary=new RoofBook(proposal.world,manifest)
      const view={site:indexedSite(temporary),manifest:temporary.save().manifest}
      check(checkDoors(view,d.id).every(x=>x.test.pass),'门口未通过双向步行，请挪开障碍或加宽。')
      for(const r of view.manifest.recipes)stairTrips(view.site,r)
      this.views.set(proposal.world,view)
      this.previous={id:proposal.id,value,label:d.title,view}
      return proposal
    }catch(e){
      if(proposal)this.session.discard(proposal.id)
      // A rejected refinement must not consume the last viable draft.
      if(old&&old.id===current?.id&&!this.session.preview){
        const restored=this.book.stage(old.value,old.label)
        this.views.set(restored.world,old.view)
        this.previous={...old,id:restored.id}
      }
      throw e
    }
  }
}
