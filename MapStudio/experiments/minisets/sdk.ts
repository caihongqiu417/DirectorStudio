/** This standalone workshop keeps its original stricter import policy.
 * The workbench can preview dependency expansion and asset remapping. */
import {capture as copy,placeCard as place,readCard} from '../../sdk/minisets/index.js'
import type {Compiled,World,XZ} from '../../sdk/index.js'
export * from '../../sdk/minisets/index.js'

export function capture(site:Compiled,ids:readonly string[],title:string):World{
  const card=copy(site,ids,title)
  const selected=new Set(ids),members=site.world.nodes.filter(n=>selected.has(n.id))
  if(members.length<2)throw Error('请选 2 至 128 件不同的物品。')
  if(members.some(n=>n.group!==members[0].group))throw Error('选中了不同组的物品。请先单独处理原组。')
  return card
}

export function placeCard(site:Compiled,input:unknown,at:XZ,yaw=0,verified:ReadonlySet<string>=new Set()){
  const card=readCard(input)
  for(const asset of card.assets){
    const existing=site.world.assets.find(a=>a.id===asset.id)
    if(existing&&JSON.stringify(existing)!==JSON.stringify(asset))throw Error('同编号模型的内容或尺寸不同。')
  }
  return place(site,card,at,yaw,verified)
}
