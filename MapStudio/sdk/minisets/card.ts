import {compile,type Compiled} from '../compiler.js'
import {blank,makeId,nodeSchema,type Node,type World} from '../model.js'
import {readWorld} from '../session.js'
import {bounds,horizontal,rotate} from '../geometry.js'
import {footprint} from '../layout.js'
import {placeFootprint} from '../placement.js'
import {visibleVariant} from '../visible-variant.js'
import {contact,floorAt,requireThat} from './site.js'
import {isMiniGroup} from './group.js'

const maxPieces=128
const nameOf=(name:string)=>{
  const title=name.trim()
  requireThat(title.length&&title.length<=80&&!/[\r\n\u2028\u2029]/.test(title),'请给作品取一个 1 至 80 字的名字。')
  return title
}
export const newGroup=(name:string)=>'小组 · '+nameOf(name)+' #'+makeId('set')
export const get=(site:Compiled,id:string)=>{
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

/** Follow actual support edges in both directions, and complete only groups
 * owned by this tool. Ordinary group labels can cover entire neighbourhoods.
 * Return authoring order, independent of which member was picked first. */
export function captureIds(site:Compiled,ids:readonly string[]):string[]{
  const nodes=new Map(site.world.nodes.map(n=>[n.id,n]))
  const children=new Map<string,string[]>(),groups=new Map<string,string[]>()
  const append=(m:Map<string,string[]>,k:string,id:string)=>{
    const row=m.get(k)
    if(row)row.push(id)
    else m.set(k,[id])
  }
  for(const n of nodes.values()){
    if(n.rest)append(children,n.rest,n.id)
    if(isMiniGroup(n.group))append(groups,n.group,n.id)
  }
  const result=new Set(ids)
  // Set iteration visits newly added members without recursive traversal.
  for(const id of result){
    requireThat(result.size<=maxPieces,'连同托住它们的物件，一张卡最多保存 128 件。')
    const n=nodes.get(id)
    requireThat(n,'请选已确认、可见的独立物件。散布里的物件要先提取。')
    if(n.rest)result.add(n.rest)
    for(const child of children.get(id)??[])result.add(child)
    for(const member of groups.get(n.group)??[])result.add(member)
    groups.delete(n.group)
  }
  const selected=site.world.nodes.filter(n=>result.has(n.id)).map(n=>n.id)
  closed(site,selected,'copy')
  return selected
}

/** A copy may carry pieces from different labels. In-place grouping and
 * splitting must never overwrite an unrelated label or part of a group. */
export function closed(site:Compiled,ids:readonly string[],mode:'copy'|'group'='group'){
  const set=new Set(ids)
  requireThat(set.size===ids.length&&ids.length>=1&&ids.length<=maxPieces,'请选 1 至 128 件不同的物品。')
  const nodes=ids.map(id=>get(site,id))
  const groups=new Set(nodes.map(n=>n.group).filter(isMiniGroup))
  if(mode==='group'){
    const group=nodes[0].group
    requireThat(nodes.every(n=>n.group===group),'选中了不同组的物品。请先单独处理原组。')
    if(group)requireThat(isMiniGroup(group),'请保留原组，在原工具中拆开后再选。')
  }
  for(const n of site.world.nodes){
    if(groups.has(n.group)&&!set.has(n.id))throw Error('请选完整的一组，还少「'+n.name+'」。')
    if(n.rest&&set.has(n.rest)!==set.has(n.id)){
      const missing=set.has(n.id)?site.world.nodes.find(v=>v.id===n.rest)!:n
      throw Error('请把承托相连的「'+missing.name+'」也选上。')
    }
  }
  return nodes
}
function propDependencies(nodes:Node[]){
  return new Set(nodes.flatMap(n=>n.body.kind==='prop'?[n.body.asset]:[]))
}

/** A card is itself a small editable World on a plane. Root Y is measured from
 * one common datum. A surface root marks a foot, an absolute root an authored
 * height. Rest children remain in the unscaled frame of their own support. */
export function capture(site:Compiled,ids:readonly string[],title:string):World{
  const nodes=closed(site,ids,'copy'), roots=nodes.filter(n=>!n.rest)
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

/** Rename a card, keeping its own ID, the group token and all member IDs.
 * Copies already placed in a World are never linked back to this card. */
export function renameCard(input:unknown,title:string):World{
  const card=readCard(input),name=nameOf(title)
  const label=card.nodes[0].group
  const group='小组 · '+name+label.slice(label.lastIndexOf(' #set_'))
  return readWorld({...card,title:name,nodes:card.nodes.map(n=>({...n,group}))})
}
