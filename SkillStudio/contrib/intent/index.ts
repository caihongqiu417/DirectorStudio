import {createSkill, modify, projectSchema, type Changes, type Project} from '../../sdk/document.js'
import {literals} from '../../sdk/author.js'
import {drawingPlan,type FrameInk} from './drawing.js'
export type {FrameInk, InkStroke, VisibleBlade} from './drawing.js'
import type {GraphEdge} from '../../sdk/graph.js'

export interface PlanInput {
  drawing?:FrameInk
  project:Project
  activeId:string|null
  selectedIds:readonly string[]
  text:string
  time:number
  revision:number
}
export interface Candidate {
  project:Project
  selectedId:string|null
  summary:string
  unresolved:string[]
  revision:number
}
/** Optional segmenter returns original text spans in order; it cannot supply edits. */
export type PlanProvider=(input:Readonly<PlanInput>)=>Promise<readonly string[]>

const ordinal=/^第([一二三四五六七八九十]|\d+)段(?:的)?/
const numbers='一二三四五六七八九十'
const colors='(?:冰蓝|天蓝|深蓝|蓝|粉|赤|红|紫|青|绿|金|黄|橙|白|黑|#[0-9a-fA-F]{6})色?'
const tint=new RegExp('^(?:拖尾|边缘|命中|蓄力|主色)?(?:改成|换成|改为|设为|用)?'+colors+'$')
const measurement=/^(?:射程|距离|范围|扩散|冷却|间隔|每秒|持续|拖尾|定身|冻结|沉默|减速)?(?:[\d.]+|[一二两三四五六七八九十半]+)(?:米|秒|枚|颗|发|片花瓣)$/
const term=/^(?:静音|无声|风声|晶音|脉冲|抬手|腾空|跃起|横扫|聚气|左手|右手|双手|直线|弧线|追踪|折返|固定镜头|推近|震屏|光环|星环|灵珠|棱晶|羽翼|冰冻|减速|定身|取消状态|取消拖尾|关闭拖尾|不要拖尾|法杖|羽扇|空手)$/
function patch(text:string,base:Project['skills'][number]):Changes {
  const value=text.replace(/^(?:把它|它|这段|这个|将它)?(?:的)?/,'').replace(/^(?:换成|改成|改为|设为|放出|释放|用)/,'')
  if(/^(不要|取消|去掉)(冰|冰冻|冻结)$/.test(value))return base.effect==='freeze'?{effect:'none'}:{}
  const flower=/^(花|花朵|花瓣)$/.test(value)
  if(!flower&&!measurement.test(value)&&!term.test(value)&&!tint.test(value))throw Error('尚无法解释「'+text+'」')
  const values=literals({text:flower?'花瓣':value,base,creating:false})
  // Colour requests can mention the charge phase without asking for a new pose.
  if(tint.test(value))delete values.action
  if(!Object.keys(values).length)throw Error('缺少可用参数「'+text+'」')
  return values
}
const conditions:Record<string,GraphEdge['when']>={再:'finish',然后:'finish',命中后:'contact',落空后:'miss',出手时:'release',生效后:'active'}
function connect(p:Project,from:string,to:string,when:GraphEdge['when']):Project {
  if(p.locks.some(l=>l.id===from&&l.part==='casting'))throw Error('上一段释放规则已锁定')
  const edges=p.graph?.edges??p.skills.flatMap(s=>s.link?[{from:s.id,to:s.link.next,when:s.link.when,wait:s.link.wait,passive:s.link.passive}]:[])
  return {...p,graph:{...p.graph,positions:p.graph?.positions??{},edges:[...edges,{from,to,when,wait:0,passive:when!=='finish'}]}}
}
export async function plan(input:PlanInput,provider?:PlanProvider):Promise<Candidate>{
  const snapshot=structuredClone(input)
  if(snapshot.drawing){
    const candidate=drawingPlan(snapshot,snapshot.drawing)
    if(candidate)return candidate
  }
  const {revision,activeId,selectedIds}=snapshot
  const original=snapshot.project
  let project=original
  let ids=selectedIds.length?[...new Set(selectedIds)]:activeId?[activeId]:[]
  let selectedId=ids[0]??null
  const notes:string[]=[]
  try{
    let source=snapshot.text.trim()
    if(provider){
      const spans=await provider(structuredClone(snapshot))
      if(!Array.isArray(spans)||!spans.every(s=>typeof s==='string')||spans.join('')!==source)throw Error('模型分句与原文不符')
      // Only explicit boundaries can change scope, even if a model splits a negation.
      if(spans.length>1 && spans.every(s=>term.test(s)||tint.test(s)||measurement.test(s)) && !tint.test(source) && !measurement.test(source))source=spans.join('，')
    }
    const clauses=source.replace(/(然后|命中后|落空后|出手时|生效后|再)/g,'，$1').split(/[，,。；;\n]+/).map(s=>s.trim()).filter(Boolean)
    if(!clauses.length)throw Error('请描述要改的段落')
    const guards:{id:string;fields:string[]}[]=[]
    for(let clause of clauses){
      const match=clause.match(ordinal)
      if(match){
        const n=Number(match[1])||numbers.indexOf(match[1])+1
        const node=original.skills[n-1]
        if(!node)throw Error('找不到'+match[0])
        ids=[node.id]
        clause=clause.slice(match[0].length)
      }
      const guard=clause.match(/^(动作|颜色|动作颜色|颜色动作)?(?:都)?(?:别动|不变|保留)$/)??clause.match(/^保留(动作|颜色|动作颜色)$/)
      if(guard){
        if(!ids.length)throw Error('请指定保留哪一段')
        for(const id of ids)guards.push({id,fields:guard[1]?[...(guard[1].includes('动作')?['action','hand','power','release','recovery','animation','prop']:[]),...(guard[1].includes('颜色')?['color','accent','look']:[])]:[]})
        continue
      }
      const order=clause.match(/^(然后|再|命中后|落空后|出手时|生效后)/)?.[0]
      const parallel=order && clause.slice(order.length).match(/^同时(?:放出|释放|生成)?(.+)$/)
      if(parallel){
        const children=parallel[1].split(/和|与|及/)
        if(ids.length!==1||children.length<2||order==='然后'||order==='再')throw Error('请指定共同触发时刻和两个效果')
        const parent=ids[0]
        for(const child of children){
          const node=createSkill()
          project={...project,skills:[...project.skills,node]}
          project=modify(project,node.id,patch(child,node))
          project=connect(project,parent,node.id,conditions[order])
          notes.push(order+'同时触发 · '+child)
          selectedId=node.id
        }
        ids=project.skills.slice(-children.length).map(s=>s.id)
        continue
      }
      const add=clause.match(/^(?:新增|新建|添加)(?:一段|一招)?/)
      if(order||add||(!project.skills.length&&!ids.length)){
        if(order&&ids.length!==1)throw Error('请选一个触发节点')
        const node=createSkill()
        project={...project,skills:[...project.skills,node]}
        if(order)project=connect(project,ids[0],node.id,conditions[order])
        ids=[node.id]
        clause=clause.slice(order?.length??add?.[0].length??0)
      }
      clause=clause.replace(/^(?:先|同时)/,'')
      if(!ids.length)throw Error('请选中要修改的段落')
      for(const id of ids){
        const base=project.skills.find(s=>s.id===id)
        if(!base)throw Error('选中的节点已不存在')
        if(clause)project=modify(project,id,patch(clause,base))
        else if(!add)throw Error('缺少动作描述')
        notes.push(base.name+' · '+(clause||'新增'))
        selectedId=id
      }
    }
    for(const guard of guards){
      const before=original.skills.find(s=>s.id===guard.id)
      const after=project.skills.find(s=>s.id===guard.id)
      if(!before||!after)throw Error('保留条件缺少原段落')
      const keys=guard.fields.length?guard.fields:Object.keys(before)
      if(keys.some(k=>JSON.stringify(Reflect.get(before,k))!==JSON.stringify(Reflect.get(after,k))))throw Error('修改与保留条件冲突')
    }
    return {project:projectSchema.parse(project),selectedId,summary:notes.join('；')||'保留原段落',unresolved:[],revision}
  }catch(error){
    return {project:original,selectedId:selectedIds[0]??activeId,summary:'未生成修改',unresolved:[error instanceof Error?error.message:'规划失败'],revision}
  }
}
