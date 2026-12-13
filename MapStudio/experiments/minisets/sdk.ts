/** Local set operations. All writes are normal World operations, including splitting. */
import {
  Session, arrangeOn, blank, bounds, checkDerivedChanges, compile, compileLandform,
  horizontal, makeId, nodeSchema, placeFootprint, planPlacement, readWorld, rotate,
  toSupport, v3, type Compiled, type Node, type Op, type World, type XYZ, type XZ,
} from '../../sdk/index.js'
import {AssemblyBook, compileAssembly} from '../../sdk/assembly-query.js'
import {crosses, footprint, type Footprint} from '../../sdk/layout.js'
import {visibleVariant} from '../../sdk/visible-variant.js'

function requireThat(ok:unknown,message:string):asserts ok {
  if(!ok) throw Error(message)
}
export function miniSite(world:World, manifest?:unknown):Compiled {
  const source=manifest===undefined ? compile(world) : compileAssembly(new AssemblyBook(world,manifest),0)
  return compileLandform({...source,world})
}

const contact=.002 // metres, same support tolerance as arrange
const maxPieces=128
const owned=/^小组 · .+ #set_[0-9a-f]{16}$/u
export const isMiniGroup=(group:string)=>owned.test(group)
const nameOf=(name:string)=>{
  const title=name.trim()
  requireThat(title.length&&title.length<=80&&!/[\r\n]/.test(title),'请给作品取一个 1 至 80 字的名字。')
  return title
}
const newGroup=(name:string)=>'小组 · '+nameOf(name)+' #'+makeId('set')
const get=(site:Compiled,id:string)=>{
  const n=site.world.nodes.find(o=>o.id===id)
  requireThat(n&&site.byId.has(id),'请选已确认、可见的独立物件。散布里的物件要先提取。')
  requireThat(!n.locked,'「'+n.name+'」已锁定。')
  requireThat(!n.anchor,'「'+n.name+'」跟着路径，请先在原工程解除关联。')
  requireThat(!/^asm_/.test(id)&&!n.group.startsWith('拼造型 ')&&!site.sections?.some(s=>s.id===id),
    '请在拼造型工具中处理组合和它的碰撞记录。')
  const b=n.body
  requireThat(b.kind==='prop'||b.kind==='light'||(b.kind==='shape'&&!b.walkable),
    '只能带走独立模型、普通形体和灯光。道路、建筑、地板和散布留在原工程。')
  return n
}

/** No implicit expansion. A missed sibling, hidden child or third-party group must be visible to the caller. */
function closed(site:Compiled,ids:readonly string[]){
  const set=new Set(ids)
  requireThat(set.size===ids.length&&ids.length>=2&&ids.length<=maxPieces,'请选 2 至 128 件不同的物品。')
  const nodes=ids.map(id=>get(site,id))
  const group=nodes[0].group
  requireThat(nodes.every(n=>n.group===group),'选中了不同组的物品。请先单独处理原组。')
  if(group)requireThat(isMiniGroup(group),'请保留原组，在原工具中拆开后再选。')
  for(const n of site.world.nodes){
    if(group&&n.group===group&&!set.has(n.id))throw Error('请选完整的一组，还少「'+n.name+'」。')
    if(n.rest&&set.has(n.rest)!==set.has(n.id)){
      const missing=set.has(n.id)?site.world.nodes.find(v=>v.id===n.rest)!:n
      throw Error('请把承托相连的「'+missing.name+'」也选上。')
    }
  }
  return nodes
}
export type Plan={base:World,ops:Op[],ids:string[],label:string,notes:string[]}
function plan(site:Compiled,ops:Op[],ids:string[],label:string,notes:string[]=[]):Plan{
  return {base:site.world,ops,ids,label,notes}
}
export function groupHere(site:Compiled,ids:readonly string[],name:string){
  const members=closed(site,ids),group=newGroup(name)
  requireThat(!members[0].group,'这些物件已经在组里。')
  return plan(site,members.map(n=>({op:'replace',node:{...n,group}})),[...ids],'在原地组成「'+name.trim()+'」')
}
export function splitHere(site:Compiled,id:string){
  const {group}=get(site,id)
  requireThat(isMiniGroup(group),'请选择本工具放下的小组。')
  const ids=site.world.nodes.filter(n=>n.group===group).map(n=>n.id)
  const members=closed(site,ids)
  return plan(site,members.map(n=>({op:'replace',node:{...n,group:''}})),ids,
    '拆开 '+ids.length+' 件，位置和承托不变')
}

function floorAt(site:Compiled,p:XZ,height:number){
  return site.ground.floor(p,height,contact)
}
function propDependencies(nodes:Node[]){
  return new Set(nodes.flatMap(n=>n.body.kind==='prop'?[n.body.asset]:[]))
}

/** A card is itself a small editable World on a plane. Root Y is measured from
 * one common datum. A surface root marks a foot, an absolute root an authored
 * height. Rest children remain in the unscaled frame of their own support. */
export function capture(site:Compiled,ids:readonly string[],title:string):World{
  const nodes=closed(site,ids), roots=nodes.filter(n=>!n.rest)
  const poses=roots.map(n=>site.byId.get(n.id)!)
  const [cx,cz]=bounds(poses.map(n=>horizontal(n.position))).center
  const feet=new Map<string,number>()
  for(const n of poses){
    if(n.body.kind==='light')continue
    const p=horizontal(n.position),y=n.position[1],floor=floorAt(site,p,y)
    requireThat(y>=floor-contact,'「'+n.name+'」已经陷入地面，请先调高。')
    if(Math.abs(y-floor)<=contact)feet.set(n.id,y)
    else {
      // A separate object touching the base is not a portable rest link.
      const external=site.objects.find(o=>{
        if(o.id===n.id||o.body.kind!=='prop')return false
        const f=footprint(o,site.library)!
        const d=rotate([p[0]-f.center[0],p[1]-f.center[1]],-f.yaw)
        return d.every((v,i)=>Math.abs(v)<=f.half[i])&&
          Math.abs(o.position[1]+placeFootprint(site,o).high-y)<=contact
      })
      requireThat(!external,'「'+n.name+'」没有绑定下方物件，请先建立承托关系。')
    }
  }
  requireThat(feet.size,'至少选一件落地的物品作为高度基准。')
  const base=Math.min(...feet.values()),group=newGroup(title)
  const used=propDependencies(nodes)
  const local=nodes.map(n=>{
    const body=n.body.kind==='prop'?{...n.body,variant:visibleVariant(n,site.library.get(n.body.asset))}:n.body
    if(n.rest)return {...n,body,group}
    const [x,y,z]=site.byId.get(n.id)!.position
    return nodeSchema.parse({...n,body,group,snap:feet.has(n.id)?'surface':'absolute',position:[x-cx,y-base,z-cz]})
  })
  const card=blank(nameOf(title))
  return readWorld({...card,nodes:local,assets:site.world.assets.filter(a=>used.has(a.id))})
}

export function readCard(input:unknown):World{
  const world=readWorld(input)
  requireThat(!world.boards.length&&!world.cameras.length&&world.terrain.form==='plane'&&
    !world.terrain.relief&&world.terrain.water===null&&world.nodes.length<=maxPieces,
    '这是一份工程，请先打开工程，选好物件再存成卡。')
  const nodes=closed(compile(world),world.nodes.map(n=>n.id))
  requireThat(isMiniGroup(nodes[0].group)&&nodes.some(n=>!n.rest&&n.snap==='surface'&&
    n.body.kind!=='light'&&n.position[1]===0),'请使用从作品架导出的卡。')
  const used=propDependencies(nodes)
  requireThat(world.assets.every(a=>used.has(a.id)),'卡中有未使用的外部模型。')
  nameOf(world.title)
  return world
}

type Box=Footprint&{id:string,low:number,high:number}
function volume(site:Compiled,n:Node):Box{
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

/** Check the actual compiled candidate, including non-solid props. Only a
 * parent and its own descendants can share a support envelope. */
function inspect(before:Compiled,after:Compiled,ids:string[]){
  const moved=new Set(ids)
  const fixed:Box[]=before.obstacles.filter(o=>!moved.has(o.id)).map(o=>({...o,entry:0}))
  for(const n of before.objects)if(!moved.has(n.id)&&n.body.kind==='prop'&&!n.body.solid)fixed.push(volume(before,n))
  const boundary=before.world.terrain.span/2, placed:Box[]=[]
  const ancestor=(a:string,b:string)=>{
    let n=after.byId.get(a)
    while(n?.rest){if(n.rest===b)return true;n=after.byId.get(n.rest)}
    return false
  }
  for(const id of ids){
    const n=after.byId.get(id)
    requireThat(n,'找不到预览里的物品。')
    const box=volume(after,n)
    for(const p of points(box)){
      requireThat(p.every(q=>Math.abs(q)<=boundary),'「'+n.name+'」超出地图边缘。')
      if(n.body.kind==='light')continue
      const terrain=before.ground.height(p),water=before.ground.waterAt(p)
      requireThat(water===null||water<=n.position[1]+contact,'「'+n.name+'」会被水淹没。')
      const {floor,ceiling}=before.ground.walkSpace(p,n.position[1],.025)
      requireThat(Math.max(terrain,floor)<=n.position[1]+.025&&ceiling>=box.high-contact,
        '「'+n.name+'」在这里会穿过地面或上方结构，请换个落点。')
      if(!n.rest&&n.snap==='surface')requireThat(n.position[1]-floor<=.04+contact,
        '「'+n.name+'」一侧会悬空超过 4 厘米，请换更平的位置。')
      for(const section of before.sections??[])requireThat(!section.at(p).some(b=>
        b.low<box.high-contact&&b.high>box.low+contact),'这里与拼装零件相交。')
    }
    if(n.body.kind==='light')continue
    const other=[...fixed,...placed].find(b=>overlap(box,b)&&!ancestor(id,b.id)&&!ancestor(b.id,id))
    requireThat(!other,'「'+n.name+'」和「'+(before.byId.get(other?.id??'')??after.byId.get(other?.id??''))?.name+'」挤在一起了。')
    placed.push(box)
  }
}

/** Caller supplies only hashes of bytes already verified locally. Missing
 * dependencies never resolve by display name, guessed geometry or network. */
export function placeCard(site:Compiled,input:unknown,at:XZ,yaw=0,verified:ReadonlySet<string>=new Set()){
  const card=readCard(input),group=newGroup(card.title)
  requireThat(at.length===2&&[...at,yaw].every(Number.isFinite),'落点和角度必须是数字。')
  const ops:Op[]=[],notes:string[]=[]
  for(const asset of card.assets){
    const existing=site.world.assets.find(a=>a.id===asset.id)
    requireThat(verified.has(asset.hash),'缺少已核验的模型文件「'+asset.name+'」。')
    if(existing)requireThat(JSON.stringify(existing)===JSON.stringify(asset),'同编号模型的内容或尺寸不同。')
    else {ops.push({op:'asset',asset});notes.push('带入模型「'+asset.name+'」')}
  }
  const keys=new Map(card.nodes.map(n=>[n.id,makeId('piece')]))
  const roots=card.nodes.filter(n=>!n.rest).map(n=>{
    const [u,v]=rotate(horizontal(n.position),yaw), p:XZ=[at[0]+u,at[1]+v]
    const ground=site.ground.height(p)
    return {n,p,ground,floor:floorAt(site,p,ground+.4)}
  })
  const offset=Math.max(...roots.filter(r=>r.n.snap==='surface').map(r=>r.floor-r.n.position[1]))
  const gap=Math.max(...roots.filter(r=>r.n.snap==='surface').map(r=>offset+r.n.position[1]-r.floor))
  requireThat(gap<=.04+1e-8,'地面高差会让一侧悬空 '+(gap*100).toFixed(1)+' 厘米，请换更平的位置。')
  notes.push('落脚点最大离地 '+(gap*100).toFixed(1)+' 厘米')
  const poses=new Map(roots.map(({n,p,ground})=>[n.id,{
    position:v3(p,offset+n.position[1]-(n.snap==='surface'?ground:0)),
    rotation:[n.rotation[0],n.rotation[1]+yaw,n.rotation[2]] as XYZ,
  }]))
  for(const n of card.nodes){
    const transform=n.rest?{rest:keys.get(n.rest)!}:poses.get(n.id)!
    ops.push({op:'insert',node:{...n,...transform,id:keys.get(n.id)!,group}})
  }
  return plan(site,ops,[...keys.values()],'放下「'+card.title+'」 · 转 '+yaw+'°',notes)
}

export function putProp(site:Compiled,asset:string,at:XZ,yaw=0,parent?:string,side:Parameters<typeof arrangeOn>[3]='any'){
  const item=site.library.get(asset)
  requireThat(item,'请先导入这个模型。')
  const piece=nodeSchema.parse({id:makeId('piece'),name:item.name,rotation:[0,yaw,0],
    body:{kind:'prop',asset,solid:item.solid,variant:0}})
  if(parent)requireThat(!get(site,parent).group,'请先拆开小组，再往上加。')
  const result=parent?{node:arrangeOn(site,parent,[piece],side)[0],hint:'跟随下方的物件'}:
    planPlacement(site,{piece,hit:{point:v3(at,floorAt(site,at,site.ground.height(at)+.4))},mode:'free',step:1,lift:0})
  return plan(site,[{op:'insert',node:result.node}],[piece.id],'摆放「'+item.name+'」',result.hint?[result.hint]:[])
}

export function adjust(site:Compiled,id:string,delta:XZ,yaw=0){
  const n=get(site,id)
  requireThat(!n.group,'请先拆开这组物件。')
  const ids=new Set([id])
  const children=new Map<string,string[]>()
  for(const o of site.world.nodes)if(o.rest){
    const row=children.get(o.rest)??[]
    row.push(o.id);children.set(o.rest,row)
  }
  for(const key of ids)for(const child of children.get(key)??[]){
    requireThat(!get(site,child).group,'上面还有别组的物件，请先处理原组。')
    ids.add(child)
  }
  if(n.rest)requireThat(!get(site,n.rest).group,'下方物件还在组中。')
  const [x,y,z]=n.position
  const [dx,,dz]=n.rest?toSupport(site.byId.get(n.rest)!,v3(delta),site.library,true):v3(delta)
  const position:XYZ=[x+dx,y,z+dz]
  if(!n.rest&&n.snap==='surface'&&(dx||dz)){
    const p=horizontal(position),from=horizontal(n.position),level=site.byId.get(id)!.position[1]
    const ground=site.ground.height(p)
    position[1]=floorAt(site,p,ground+.4)-ground+level-floorAt(site,from,level)
  }
  const node=nodeSchema.parse({...n,position,rotation:[n.rotation[0],n.rotation[1]+yaw,n.rotation[2]]})
  return plan(site,[{op:'replace',node}],[...ids],'调整「'+n.name+'」'+(ids.size>1?'，带动上方 '+(ids.size-1)+' 件':''))
}

/** Narrow Chinese commands address only the selected piece, in world axes. */
export function byWords(site:Compiled,id:string,text:string){
  const m=/^(?:往|向)?(东|西|南|北|左转|右转)\s*(\d+(?:\.\d+)?)\s*(厘米|米|度)$/.exec(text.trim())
  requireThat(m,'可输入“向东 3 厘米”或“左转 15 度”，一次只改一件。')
  const [,way,value,unit]=m,amount=Number(value)
  requireThat(amount>0&&Number.isFinite(amount)&&way.endsWith('转')===(unit==='度'),'请检查数值和单位。')
  const d=amount*(unit==='厘米'?.01:1)
  if(unit==='度')return adjust(site,id,[0,0],way==='左转'?d:-d)
  return adjust(site,id,[way==='东'?d:way==='西'?-d:0,way==='南'?d:way==='北'?-d:0])
}

/** Bind the proposal to the immutable head. Do not replace another tool's
 * pending review. Validation errors roll back only our own proposal. */
export function stage(session:Session,p:Plan,manifest?:unknown){
  requireThat(!session.preview,'请先确认或放弃当前预览。')
  requireThat(p.base===session.world,'工程已变化，请重新预览。')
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
