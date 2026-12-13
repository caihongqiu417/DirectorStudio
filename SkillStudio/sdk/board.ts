import {projectSchema,type Project} from './document.js'
import {validateEdges,type GraphEdge} from './graph.js'
import type {Behavior} from './behavior.js'
import type {Skill} from './model.js'

type Graph=NonNullable<Project['graph']>

/** 读取旧作品时只投影连线，直到玩家实际编辑图才转换存储格式。 */
export function graphOf(p:Project):Graph{
  if(p.graph)return p.graph
  const edges:GraphEdge[]=[]
  for(const {id,link} of p.skills){
    if(!link)continue
    const {next,when,wait,passive}=link
    edges.push({from:id,to:next,when,wait,passive})
  }
  if(new Set(edges.map(e=>e.to)).size!==edges.length)
    throw Error('旧联动有多招共享同一步，请先在释放规则中解除多余连线')
  try{validateEdges(p.skills,edges)}
  catch(e){
    const reason=e instanceof Error?e.message:'旧联动无效'
    throw Error(reason+'，请先在释放规则中调整旧联动')
  }
  return {edges,positions:{}}
}

export function graphRoot(p:Project,id:string):string{
  const parent=new Map(graphOf(p).edges.map(e=>[e.to,e.from]))
  const seen=new Set<string>()
  while(parent.has(id)){
    if(seen.has(id))throw Error('连线会形成循环')
    seen.add(id)
    id=parent.get(id)!
  }
  return id
}

function writeGraph(p:Project,previous:Graph,skills:Project['skills'],graph:Graph):Project{
  validateEdges(skills,graph.edges)
  for(const {id,part} of p.locks){
    if(part!=='casting')continue
    // 触发时间相同时同一节点的出边顺序决定执行顺序。可重排其他节点的边。
    const before=previous.edges.filter(e=>e.from===id)
    const after=graph.edges.filter(e=>e.from===id)
    if(before.length!==after.length||before.some((e,i)=>{
      const n=after[i]
      return e.to!==n.to||e.when!==n.when||e.wait!==n.wait||e.passive!==n.passive
    }))throw Error('释放规则已锁定，无法修改该技能的出边')
  }
  const clean=skills.map(({link,...s})=>s)
  const result=projectSchema.safeParse({...p,skills:clean,graph})
  if(!result.success){
    const issue=result.error.issues[0]
    if(issue.code==='custom')throw Error(issue.message)
    if(issue.path[1]==='positions')throw Error('请检查节点位置')
    throw Error('请检查技能和连线参数')
  }
  return result.data
}

export function reviseGraph(p:Project,edges:GraphEdge[],positions:Graph['positions']):Project{
  return writeGraph(p,graphOf(p),p.skills,{...p.graph,edges,positions})
}

/** 把已有入口或任意新技能接到触发条件上。创建和接线共用同一份可撤销候选。 */
export function attachNode(p:Project,from:string,when:GraphEdge['when'],
    node:string|{skill:Skill,behavior?:Behavior},options:Partial<Pick<GraphEdge,'wait'|'passive'>>={}):Project{
  const before=graphOf(p)
  const target=typeof node==='string'?p.skills.find(q=>q.id===node):node.skill
  if(!target)throw Error('找不到要接入的技能')
  const skills=typeof node==='string'?p.skills:[...p.skills,target]
  const parallel=(when==='start'||when==='release')&&!target.melee
  const edge={from,to:target.id,when,wait:options.wait??0,passive:options.passive??parallel}
  const graph={...before,edges:[...before.edges,edge]}
  if(typeof node!=='string'&&node.behavior)graph.behaviors={...before.behaviors,[target.id]:node.behavior}
  return writeGraph(p,before,skills,graph)
}

/** 删除只断开相邻连线，原有下游分支各自保留。 */
export function removeNode(p:Project,id:string):Project{
  if(!p.skills.some(s=>s.id===id))throw Error('找不到要删除的技能')
  if(p.locks.some(l=>l.id===id))throw Error('请先解除该技能的锁定')
  const previous=graphOf(p)
  const positions={...previous.positions}
  delete positions[id]
  const edges=previous.edges.filter(e=>e.from!==id&&e.to!==id)
  const graph={...previous,edges,positions}
  if(previous.behaviors){graph.behaviors={...previous.behaviors};delete graph.behaviors[id]}
  const updated={...p}
  if(p.ink)updated.ink=p.ink.filter(i=>i.skillId!==id)
  if(p.slots)updated.slots=p.slots.filter(s=>s.entry!==id)
  if(p.previewEntry===id)delete updated.previewEntry
  return writeGraph(updated,previous,p.skills.filter(s=>s.id!==id),graph)
}
