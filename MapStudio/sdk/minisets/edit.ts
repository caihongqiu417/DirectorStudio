import type {Compiled} from '../compiler.js'
import {makeId,nodeSchema,type XZ,type XYZ} from '../model.js'
import {arrange as arrangeOn} from '../arrange.js'
import {horizontal,v3} from '../geometry.js'
import {planPlacement} from '../placement-plan.js'
import {toSupport} from '../rest.js'
import {closed,get,newGroup} from './card.js'
import {isMiniGroup} from './group.js'
import {floorAt,groundLevel,plan,requireThat} from './site.js'

export function groupHere(site:Compiled,ids:readonly string[],name:string){
  requireThat(ids.length>=2,'请选择至少两件物品成组。')
  const members=closed(site,ids),group=newGroup(name)
  requireThat(!members[0].group,'这些物件已经在组里。')
  return plan(site,members.map(n=>({op:'replace',node:{...n,group}})),[...ids],'在原地组成「'+name.trim()+'」')
}
export function splitHere(site:Compiled,id:string){
  const {group}=get(site,id)
  requireThat(isMiniGroup(group),'请选择本工具放下的小组。')
  const ids=site.world.nodes.filter(n=>n.group===group).map(n=>n.id)
  // A new prop added afterwards may rest on a member without belonging
  // to this group. Splitting changes only labels, never support edges.
  const members=ids.map(key=>get(site,key))
  return plan(site,members.map(n=>({op:'replace',node:{...n,group:''}})),ids,
    '拆开 '+ids.length+' 件，位置和承托不变')
}

export function putProp(site:Compiled,asset:string,at:XZ,yaw=0,parent?:string,side:Parameters<typeof arrangeOn>[3]='any'){
  const item=site.library.get(asset)
  requireThat(item,'请先导入这个模型。')
  const piece=nodeSchema.parse({id:makeId('piece'),name:item.name,rotation:[0,yaw,0],
    body:{kind:'prop',asset,solid:item.solid,variant:0}})
  if(parent)requireThat(!get(site,parent).group,'请先拆开小组，再往上加。')
  const result=parent?{node:arrangeOn(site,parent,[piece],side)[0],hint:'跟随下方的物件'}:
    planPlacement(site,{piece,hit:{point:v3(at,groundLevel(site,at).floor)},mode:'free',step:1,lift:0})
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
    const {ground,floor}=groundLevel(site,p)
    position[1]=floor-ground+level-floorAt(site,from,level)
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
