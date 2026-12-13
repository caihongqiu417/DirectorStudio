import type {Action,Instructions} from './instructions.js'
import type {Selection} from './selection.js'

/** A per-request permission chosen by the author. The grammar and the
 * interpreter use the same allow-list. Never silently drop disallowed actions.
 * Scope is about authored data. Grounded and anchored instances still follow
 * the terrain and roads that support them. */
const rules={
  ground:{verbs:['land','sea','coast','brush'],hint:'只修改地面或水位。未要求的地形参数保持原值。'},
  plant:{verbs:['plant'],hint:'只种植。混合种植时写一个 plant，assets 列出全部品种的编号。圈画时不要填坐标。'},
  add:{verbs:['path','straight','approach','connections','parallel','build','place','plant','scatter','shape','light'],hint:'只添加新物件、道路或植被。不要改变已有物件和环境。建筑指定前后门时用 entry=through 和有完整墙的 frame（石砌 arch、木构 timber、框架 beam 或玻璃 glass）。通到门口的路必须用 approach，from 写出发方位，building 写楼名，不要再添加 path。'},
  branches:{verbs:['connections'],hint:'只铺一组从同一起点通往同一终点的分路。用一个 connections，from 起点，to 终点，via 数组每项代表一条不同的路经过的位置。左上是西北，左下是西南，右上是东北，右下是东南。'},
  parallel:{verbs:['parallel'],hint:'只铺一组平行路。用一个 parallel 表达，axis 按用户的起点到终点顺序写北到南、南到北、西到东或东到西。只有没指定起点时才用南北或东西。count 是道路条数，width 是每条宽度，中心间隔或间距必须写入 spacing（米）。'},
  loop:{verbs:['path'],hint:'只铺一条环路。沿边界依次列出经过的角和转弯处，编辑器负责接回起点。'},
  weather:{verbs:['sky'],hint:'只调整天空、季节、光线与天气，保留地形和物件，不放置灯具。'},
  arrange:{verbs:['arrange'],hint:'只在所选物件上放东西，target 用 selection。'},
  selected:{verbs:['edit'],hint:'只修改当前选中物件。target 必须为 selection，不要添加、删除或解除锁定。'}
} satisfies Record<string,{verbs:Action['action'][],hint:string}>
export type AuthorScope=keyof typeof rules
export const isRoadGroup=(scope?:AuthorScope)=>scope==='branches'||scope==='parallel'||scope==='loop'
export function roadCountRule(scope?:AuthorScope,count?:number){
  if(count===undefined)return
  if(scope!=='branches'&&scope!=='parallel')throw Error('只有并排或共用起终点时才能指定道路条数。')
  if(!Number.isInteger(count)||count<2||count>32)throw Error('请填 2 到 32 之间的整数条数，或留空。')
  return count
}
export function scopeRule(scope:AuthorScope,selection:Selection){
  const rule=rules[scope]
  if(!rule)throw Error('不支持的修改范围。')
  if(scope==='arrange'&&(selection.ids.length!==1||selection.stroke))throw Error('请先清掉笔迹并选中一个能放东西的物件。')
  if(scope==='selected'&&!selection.ids.length)throw Error('先点击要修改的物件。')
  if(scope==='weather'&&selection.stroke)throw Error('调整天气前，请先清除笔迹。')
  if(isRoadGroup(scope)&&selection.stroke)throw Error('要按文字铺一组路，请先清除笔迹。想沿笔迹铺路，请选「添路和物件」。')
  if(scope!=='selected'&&selection.stroke?.surface)throw Error('这笔选中了物件，请先清除笔迹或只改所选。')
  const verbs:readonly string[]=selection.stroke&&scope==='ground'?['brush']:rule.verbs
  return {verbs,hint:rule.hint}
}
export function checkScope(scope:AuthorScope,selection:Selection,plan:Instructions){
  const {verbs,hint}=scopeRule(scope,selection)
  if(isRoadGroup(scope)&&plan.actions.length!==1)throw Error('请把这些路作为一组来铺。'+hint)
  if(scope==='loop'&&plan.actions.some(a=>a.action!=='path'||a.use!=='road'))throw Error('环路只能用于道路。')
  const valid=plan.actions.every(a=>verbs.includes(a.action)&&
    (scope!=='arrange'||a.action==='arrange'&&a.target==='selection')&&
    (scope!=='selected'||a.action==='edit'&&a.target==='selection'))
  if(!valid||plan.title!==undefined||plan.story!==undefined)throw Error('超出本次修改范围。'+hint+'不能改工程名称和故事。')
}
