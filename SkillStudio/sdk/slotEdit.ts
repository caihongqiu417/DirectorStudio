import {parseSlots,type SlotRole} from './slotintent.js'
import {bindSlot,composeSlots} from './loadout.js'
import {fighterEdit} from './fighter.js'
import {choreograph} from './choreography.js'
import {createBlockSkill} from './blocks.js'
import {literals} from './author.js'
import {modify,type Project} from './document.js'
import {makeBehavior,behaviorNames,type Kind} from './behavior.js'
import {graphOf} from './board.js'

export const slotNames={basic:'普攻',skill:'技能',ultimate:'大招'}
type Draft={project:Project;selectedId:string}
const current=/^(当前|选中|这)(这一|的)?(段|招|动作|节点)$/
function draftAction(p:Project,raw:string,selection?:string):Draft{
  const text=raw.trim().replace(/^[「“"]|[」”"]$/g,'')
  const matches=p.skills.filter(s=>current.test(text)?s.id===selection:s.name===text)
  const bound=matches.filter(s=>p.slots?.some(slot=>slot.entry===s.id))
  const source=matches.find(s=>s.id===selection)??(matches.length===1?matches[0]:bound.length===1?bound[0]:undefined)
  if(source)return {project:p,selectedId:source.id}
  if(matches.length>1)throw Error('有好几段叫「'+text+'」，请选中想用的那段。')
  if(current.test(text))throw Error('先选中想用的那段动作。')
  const kind=(Object.keys(behaviorNames) as Kind[]).find(k=>behaviorNames[k]===text)
  if(kind){
    const q=createBlockSkill(text),g=graphOf(p)
    q.sound='off'
    return {selectedId:q.id,project:{...p,skills:[...p.skills,q],graph:{...g,behaviors:{...g.behaviors,[q.id]:makeBehavior(kind)}}}}
  }
  // A binding describes a new, independent entry. Never attach it to the selected node by accident.
  const empty:Project={...p,skills:[],slots:undefined,previewEntry:undefined,ink:undefined,locks:[],graph:undefined}
  const made=fighterEdit(empty,text)??choreograph(empty,text)
  if(made){
    const work=made.project,g=graphOf(p),sub=graphOf(work)
    return {selectedId:work.skills[0].id,project:{...p,skills:[...p.skills,...work.skills],
      graph:{positions:{...g.positions,...sub.positions},edges:[...g.edges,...sub.edges],
        behaviors:{...g.behaviors,...sub.behaviors}}}}
  }
  const q=createBlockSkill(text.slice(0,32))
  const changes=literals({base:q,text,creating:true})
  if(!Object.keys(changes).length)throw Error('没找到「'+text+'」。可以先选中一段，再装入技能栏。')
  return {project:modify({...p,skills:[...p.skills,q]},q.id,changes),selectedId:q.id}
}

/** 分开处理装配与编排。角色只有一种同类入口时才按类别自动选择。 */
export function slotEdit(p:Project,text:string,selection?:string):Draft|undefined{
  const intent=parseSlots(text)
  if(!intent)return
  if(intent.type==='combo'){
    if(!p.slots?.length&&!intent.roles.includes('ultimate'))return
    const ids=intent.roles.map(role=>{
      const matches=p.slots?.filter(s=>s.role===role)??[]
      if(!matches.length)throw Error('还没装入'+slotNames[role]+'。选中一段，点「技能栏」装入。')
      if(matches.length>1)throw Error('有多个'+slotNames[role]+'，请在技能栏按顺序点选想用的招式。')
      return matches[0].id
    })
    const project=composeSlots(p,ids)
    return {project,selectedId:project.skills[p.skills.length].id}
  }
  let project=p,selectedId=''
  const used=new Set<SlotRole>()
  for(const {role,text:what} of intent.items){
    const known=p.slots?.filter(slot=>slot.role===role)??[]
    if(known.length>1)throw Error('有多个'+slotNames[role]+'，请先在技能栏选定要换的那一个。')
    const draft=draftAction(project,what,selection)
    if(draft.project.skills.length>16)throw Error('工程最多 16 段，请先移除不用的动作。')
    const entry=draft.selectedId
    const name=current.test(what)?draft.project.skills.find(s=>s.id===entry)!.name:what
    project=bindSlot(draft.project,entry,role,name.slice(0,32),used.has(role)?undefined:known[0]?.id)
    used.add(role)
    selectedId||=entry
  }
  return {project,selectedId}
}
