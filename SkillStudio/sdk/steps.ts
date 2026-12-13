import {projectSchema,type Project} from './document.js'
import type {Skill} from './model.js'

export type StepEdit =
  | {action:'move';id:string;to:number}
  | {action:'duplicate';id:string}
  | {action:'remove';id:string}
  | {action:'insert';after:string;skill:Skill}

/** 按联动关系展开，每个技能只列一次。链外的入口也包括指向首招的联动。 */
export function stepsOf(p:Project,root:string){
  const byId=new Map(p.skills.map(s=>[s.id,s]))
  const seen=new Set<string>(),skills:Skill[]=[]
  let current=byId.get(root)
  while(current&&!seen.has(current.id)){
    skills.push(current)
    seen.add(current.id)
    current=current.link?byId.get(current.link.next):undefined
  }
  const shared=p.skills.some(s=>!seen.has(s.id)&&s.link&&seen.has(s.link.next))
  return {skills,cycle:!!current,shared}
}

function sameLink(a:Skill['link'],b:Skill['link']){
  return a?.next===b?.next&&a?.when===b?.when&&a?.wait===b?.wait&&a?.passive===b?.passive
}

/** 返回可送给 Session.propose 的新工程。to 是移动后的下标，从 0 开始。
 * 触发条件属于接招槽位。移动只换技能，插入或删除才增减对应的入边。 */
export function editSteps(p:Project,root:string,op:StepEdit):{project:Project;root:string;selected:string}{
  const {skills,cycle,shared}=stepsOf(p,root)
  if(!skills.length)throw Error('找不到这组技能')
  if(cycle)throw Error('请先解除循环联动')
  if(shared)throw Error('其他技能也在使用这组联动，请先解除共享')
  if(skills.at(-1)?.link)throw Error('下一招不存在，请先解除联动')
  const id=op.action==='insert'?op.after:op.id
  const index=skills.findIndex(s=>s.id===id)
  if(index<0)throw Error('这一步不在当前技能组中')
  const source=skills[index]
  const members=new Set(skills.map(s=>s.id))
  const edges=skills.slice(0,-1).map(s=>s.link!)
  let selected=id
  let locks=p.locks
  switch(op.action){
    case 'move':{
      if(!Number.isInteger(op.to)||op.to<0||op.to>=skills.length)throw Error('移动位置超出范围')
      if(op.to===index)return {project:p,root,selected}
      skills.splice(index,1)
      skills.splice(op.to,0,source)
      break
    }
    case 'remove':{
      if(locks.some(l=>l.id===id))throw Error('请先解除这一步的锁定')
      if(skills.length===1)throw Error('只剩一步，请从技能列表删除')
      skills.splice(index,1)
      edges.splice(Math.max(0,index-1),1)
      selected=skills[Math.min(index,skills.length-1)].id
      break
    }
    case 'duplicate':
    case 'insert':{
      if(p.skills.length>=16)throw Error('一个工程最多容纳 16 个技能')
      let added:Skill
      if(op.action==='insert'){
        added=op.skill
        if(p.skills.some(s=>s.id===added.id))throw Error('技能编号已存在')
        if(added.link)throw Error('请插入未联动的技能')
      }else{
        added={...source,id:crypto.randomUUID(),name:source.name.slice(0,35)+' · 副本'}
        locks=[...locks,...locks.filter(l=>l.id===id).map(l=>({...l,id:added.id}))]
        if(locks.length>128)throw Error('工程锁定项已满')
      }
      skills.splice(index+1,0,added)
      edges.splice(index,0,{next:added.id,when:'finish',wait:0,passive:false})
      selected=added.id
      break
    }
    default:throw Error('未知的编排操作')
  }
  const chain=skills.map(({link,...skill},i)=>{
    const next=skills[i+1]
    const edge=next?{...edges[i],next:next.id}:undefined
    if(!sameLink(link,edge)&&p.locks.some(l=>l.id===skill.id&&l.part==='casting'))
      throw Error('释放规则已锁定，请先解锁')
    return edge?{...skill,link:edge}:skill
  })
  // 复用本组在列表中的位置，其他组即使穿插排列也保持原有顺序。
  const ordered:Skill[]=[]
  let slot=0,cursor=0
  for(const item of p.skills){
    if(!members.has(item.id)){ordered.push(item);continue}
    const edited=slot++===index
    if(edited&&op.action==='remove')continue
    ordered.push(chain[cursor++])
    if(edited&&(op.action==='insert'||op.action==='duplicate'))ordered.push(chain[cursor++])
  }
  const result=projectSchema.safeParse({...p,skills:ordered,locks})
  if(!result.success){
    const issue=result.error.issues[0]
    throw Error(issue.code==='custom'?issue.message:'请检查技能参数')
  }
  return {project:result.data,root:chain[0].id,selected}
}
