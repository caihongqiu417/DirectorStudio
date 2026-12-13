import type {Skill} from './model.js'

/** One connection between two skill IDs. Wait is in seconds after the trigger. */
export interface GraphEdge {
  from:string
  to:string
  /** start 从上游实际起势计时，旧版单线 link 仍使用原有五种条件。 */
  when:'start'|NonNullable<Skill['link']>['when']
  wait:number
  passive:boolean
}

const conditions=new Set<GraphEdge['when']>(['start','contact','finish','release','miss','active'])

/** Disconnected trees and unused nodes are valid while the player is editing. */
export function validateEdges(skills:Skill[],edges:GraphEdge[]):void{
  if(!Array.isArray(skills)||!Array.isArray(edges))throw Error('请提供技能和连线列表')
  const nodes=new Set<string>()
  for(const skill of skills){
    if(!skill||typeof skill.id!=='string'||!skill.id)throw Error('缺少技能编号')
    if(nodes.has(skill.id))throw Error('技能编号重复')
    nodes.add(skill.id)
  }
  const parent=new Map<string,string>()
  for(const edge of edges){
    if(!edge||!nodes.has(edge.from)||!nodes.has(edge.to))throw Error('连线引用了不存在的技能')
    if(edge.from===edge.to)throw Error('不能连回自己，连线会形成循环')
    if(parent.get(edge.to)===edge.from)throw Error('请勿重复连接两个技能')
    if(parent.has(edge.to))throw Error('每个技能只能有一条输入连线')
    if(!conditions.has(edge.when))throw Error('未知的连线触发条件')
    if(!Number.isFinite(edge.wait)||edge.wait<0||edge.wait>15)throw Error('连线等待时间应为 0 至 15 秒')
    if(typeof edge.passive!=='boolean')throw Error('请选择连线是否被动触发')
    parent.set(edge.to,edge.from)
  }
  // Check every component, including ones outside the current playback root.
  const checked=new Set<string>()
  for(const id of nodes){
    const path=new Set<string>()
    let cursor:string|undefined=id
    while(cursor!==undefined&&!checked.has(cursor)){
      if(path.has(cursor))throw Error('连线会形成循环')
      path.add(cursor)
      cursor=parent.get(cursor)
    }
    for(const node of path)checked.add(node)
  }
}
