import {attachNode,graphOf} from './board.js'
import {projectSchema,type Project} from './document.js'
import {validateEdges,type GraphEdge} from './graph.js'

type Timing=Pick<GraphEdge,'from'|'when'>&Partial<Pick<GraphEdge,'wait'|'passive'>>

/** Copy a branch into an independent candidate. Source IDs never become references
 * into the destination. Positions, actor slots, camera context and stage stay local. */
export function borrowSkill(target:Project,at:Timing,source:Project,entry:string,
  options:{branch?:boolean,makeId?:()=>string}={}){
  const src=graphOf(source)
  validateEdges(source.skills,src.edges)
  const selected=[entry]
  if(options.branch)for(const id of selected){
    for(const edge of src.edges)if(edge.from===id)selected.push(edge.to)
  }
  if(selected.length+target.skills.length>16)throw Error('接上后会超过 16 段。可以只借这一招，或先删掉不用的段落。')
  const mapping=new Map(selected.map(id=>[id,options.makeId?.()??crypto.randomUUID()]))
  const motions=[...target.motions??[]]
  const copies=selected.map(id=>{
    const original=source.skills.find(s=>s.id===id)
    if(!original)throw Error('作品中找不到这一招')
    if(original.animation){
      const file=source.motions?.find(q=>q.id===original.animation!.source)
      if(!file)throw Error('这招缺少动作文件')
      const same=motions.find(q=>q.id===file.id)
      if(same&&file.data!==same.data)throw Error('两个工程的同编号动作内容不同')
      if(!same)motions.push(file)
    }
    const {link,...fields}=original
    return {skill:{...fields,id:mapping.get(id)!},behavior:src.behaviors?.[id]}
  })
  let project=motions.length?{...target,motions}:target
  for(const [i,node] of copies.entries()){
    if(!i)project=attachNode(project,at.from,at.when,node,at)
    else{
      const edge=src.edges.find(e=>e.to===selected[i])!
      project=attachNode(project,mapping.get(edge.from)!,edge.when,node,edge)
    }
  }
  const ink=source.ink?.filter(q=>mapping.has(q.skillId)).map(q=>({...q,skillId:mapping.get(q.skillId)!}))
  if(ink?.length)project.ink=[...target.ink??[],...ink]
  for(const lock of source.locks)if(mapping.has(lock.id))project.locks.push({...lock,id:mapping.get(lock.id)!})
  return {project:projectSchema.parse(project),entry:mapping.get(entry)!,mapping}
}
