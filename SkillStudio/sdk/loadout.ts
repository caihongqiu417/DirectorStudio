import {graphOf} from './board.js'
import {projectSchema,type Project} from './document.js'
import {validateEdges} from './graph.js'

type Slot=NonNullable<Project['slots']>[number]

function checked(p:Project):Project{
  const result=projectSchema.safeParse(p)
  if(result.success)return result.data
  const issue=result.error.issues[0]
  if(issue.path[0]==='slots')throw Error('请检查技能栏的名称、类别和入口')
  if(issue.path[0]==='ink')throw Error('组合后的笔迹超过工程容量，请减少段数或笔迹')
  if(issue.path[0]==='locks')throw Error('组合后的锁定项过多，请减少段数')
  throw Error(issue.message)
}

/** 槽位只引用原节点。类别不限制技能类型、职业、排列顺序或同类数量。 */
export function bindSlot(p:Project,entry:string,role:Slot['role'],name?:string,replaceId?:string):Project{
  const source=p.skills.find(s=>s.id===entry)
  if(!source)throw Error('找不到要绑定的技能入口')
  const slots=[...(p.slots??[])]
  const index=replaceId===undefined?slots.length:slots.findIndex(s=>s.id===replaceId)
  if(index<0)throw Error('找不到要换绑的技能栏位置')
  if(index>=16)throw Error('技能栏最多 16 项，请先移除一项或换绑已有位置')
  const old=slots[index]
  const title=(name??old?.name??source.name.slice(0,32).replace(/[\uD800-\uDBFF]$/,'')).trim()
  if(!title||title.length>32)throw Error('名称需要 1 至 32 个字符')
  slots[index]={id:old?.id??crypto.randomUUID(),role,name:title,entry}
  return checked({...p,slots})
}

/** 只移除引用，工程中的原技能、关联素材和已经编排的副本都保留。 */
export function unbindSlot(p:Project,slotId:string):Project{
  const slots=(p.slots??[]).filter(s=>s.id!==slotId)
  if(slots.length===(p.slots?.length??0))throw Error('找不到要移除的技能栏位置')
  return checked({...p,slots})
}

/**
 * 按用户顺序追加整棵子树，每次使用重新分配节点编号。只在两棵树之间
 * 追加主动结束连线，不改原图，也不把命中、落空或被动效果当成接招点。
 */
export function composeSlots(p:Project,slotIds:readonly string[]):Project{
  return instantiate(p,slotIds,true)
}

/** 给宿主试放的独立工程，起点为 skills[0]。16 段上限只计算实际取用的副本。 */
export function projectSlots(p:Project,slotIds:readonly string[]):Project{
  return instantiate(p,slotIds,false)
}

function instantiate(p:Project,slotIds:readonly string[],append:boolean):Project{
  if(!slotIds.length)throw Error('请先选择要编排的技能')
  const graph=graphOf(p)
  validateEdges(p.skills,graph.edges)
  const slots=new Map(p.slots?.map(slot=>[slot.id,slot]))
  const sources=new Map(p.skills.map(skill=>[skill.id,skill]))
  const skills=append?[...p.skills]:[],edges=append?[...graph.edges]:[]
  const behaviors:NonNullable<typeof graph.behaviors>=append?{...graph.behaviors}:{}
  const locks=append?[...p.locks]:[],ink=append?[...(p.ink??[])]:[]
  let previous:string|undefined
  for(const [index,id] of slotIds.entries()){
    const slot=slots.get(id)
    if(!slot)throw Error('第 '+(index+1)+' 项没有绑定技能，请重新选择')
    if(!sources.has(slot.entry))throw Error('找不到「'+slot.name+'」的技能入口')

    // 只从入口向下走。可单独复用已有连招的中段，不带入父节点或兄弟分支。
    const copies=new Map<string,string>()
    function visit(node:string){
      if(copies.has(node))return
      copies.set(node,crypto.randomUUID())
      for(const edge of graph.edges)if(edge.from===node)visit(edge.to)
    }
    visit(slot.entry)
    if(skills.length+copies.size>16)
      throw Error('工程最多 16 段。「'+slot.name+'」需要 '+copies.size+' 段，剩余 '+(16-skills.length)+' 段，请减少组合或选择更短的分支')

    for(const [source,copy] of copies){
      // 原技能保留旧 link 以便往返。副本只使用重新映射后的蓝图连线。
      const {link,...node}=sources.get(source)!
      skills.push({...node,id:copy})
      if(graph.behaviors&&Object.hasOwn(graph.behaviors,source))behaviors[copy]=graph.behaviors[source]
    }
    if(previous)edges.push({from:previous,to:copies.get(slot.entry)!,when:'finish',passive:false,wait:0})
    for(const edge of graph.edges)if(copies.has(edge.from))
      edges.push({...edge,from:copies.get(edge.from)!,to:copies.get(edge.to)!})
    for(const lock of p.locks)if(copies.has(lock.id))locks.push({...lock,id:copies.get(lock.id)!})
    for(const stroke of p.ink??[])if(copies.has(stroke.skillId))ink.push({...stroke,skillId:copies.get(stroke.skillId)!})

    if(index===slotIds.length-1)break
    let tail=slot.entry
    while(true){
      const finish=graph.edges.filter(e=>e.from===tail&&e.when==='finish'&&!e.passive)
      // 与 buildSequence 一致，行为不占用角色的主动动作。并行时优先跟随表演；
      // 没有表演时，单独串联的位移、等待等行为仍要执行到结束。
      const active=finish.filter(e=>!graph.behaviors||!Object.hasOwn(graph.behaviors,e.to))
      const next=active.length?active:finish
      if(next.length>1)throw Error('「'+slot.name+'」有多条主动结束连线，请先选定一条主线再接下一招')
      if(!next.length)break
      tail=next[0].to
    }
    previous=copies.get(tail)
  }
  // 沿用动作附件，复制各自的裁剪和播放设置。新节点交给蓝图排版，避免覆盖原位置。
  const previewEntry=skills[append?p.skills.length:0].id
  const output:Project={...p,skills,locks,previewEntry,...p.ink&&{ink},
    graph:{positions:append?graph.positions:{},edges,...graph.behaviors&&{behaviors}}}
  if(!append){
    // 槽位和归档原稿属于来源工程。只打包实际引用的动作，复用同一附件的多段各自保留裁剪区间。
    delete output.slots
    delete output.sketchSource
    if(p.motions){
      const used=new Set(skills.map(s=>s.animation?.source))
      output.motions=p.motions.filter(m=>used.has(m.id))
    }
  }
  return checked(output)
}
