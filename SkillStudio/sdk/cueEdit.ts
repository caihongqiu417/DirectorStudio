import {behaviorNames,parseBehavior} from './behavior.js'
import {createBlockSkill} from './blocks.js'
import {attachNode,graphOf,reviseGraph} from './board.js'
import type {Project} from './document.js'

function normalize(prompt:string){
  return prompt.normalize('NFKC').replace(/\s+/g,'').replace(/[。!]+$/,'')
    .replace(/,?(?:其他|其余)(?:部分)?(?:不变|别动)$/,'')
    .replace(/^(?:请|帮我|把|让|将|在)*(?:这一?招|这个技能)?(?:的|在)?/,'')
    .replace(/(?:往前|向前)?(?:冲刺|突进)|(?:往前|向前)冲/g,'突进')
    .replace(/(?:加|套|开|上|亮)(?:一?个|一?层)?护?盾|护罩/g,'护盾')
    .replace(/两(?=米|帧|秒)/g,'二').replace(/半(?=米|秒)/g,'0.5')
    .replace(/[零一二三四五六七八九十]+(?:点[零一二三四五六七八九]+)?(?=米|帧|秒)/g,value=>value
      .replace(/[零一二三四五六七八九]/g,c=>String('零一二三四五六七八九'.indexOf(c)))
      .replace(/(\d)?十(\d)?/,(_,a,b)=>(a??'1')+(b??'0')).replace('点','.'))
}

const newCue=/^(蓄力到?一半|(?:起手|起势|一开始)(?:后?第?-?\d+(?:\.\d+)?[秒帧]后?)?|第-?\d+(?:\.\d+)?帧)(?:的时候|时)?,?(?:就|先|再)?(?:给自己)?(.+)$/
const movementOrShield=/^(?:(?:突进|闪现|回身)(?:-?\d+(?:\.\d+)?米)?|护盾)(?:持续-?\d+(?:\.\d+)?秒)?$/
const retime=/^(突进|闪现|回身|护盾)(?:的时间)?再?(?:(?:挪到|移到|调到|改到|改成)第?(-?\d+(?:\.\d+)?[帧秒])|(提前|早|晚|推迟|延后)(一?[点些]|-?\d+(?:\.\d+)?[帧秒]))$/

function seconds(raw:string,fps:number){
  const n=Number(raw.slice(0,-1))
  if(n<0||!Number.isFinite(n))throw Error('请填从起手开始的非负时间')
  if(raw.endsWith('秒'))return n
  if(!Number.isInteger(n))throw Error('帧数需要是整数')
  return n/fps
}

/** 只接受完整的一句起势编排或改时指令。第 0 帧是所选招式真正开始的时刻。 */
export function cueEdit(p:Project,prompt:string,selectedId:string):Project|undefined{
  const text=normalize(prompt)
  const add=text.match(newCue),edit=text.match(retime)
  if(add?!movementOrShield.test(add[2]):!edit)return
  const selected=p.skills.find(s=>s.id===selectedId)
  if(!selected)throw Error('请先点选要改的那一招')
  const graph=graphOf(p)
  let draft:Project
  if(add){
    if(p.skills.length>=16)throw Error('本工程最多 16 段')
    if(add[1].startsWith('蓄力')&&graph.behaviors?.[selectedId])throw Error('请先点选要蓄力的那一招')
    if(add[2].includes('-'))throw Error('距离和持续时间不能为负数')
    // 时间前缀只管何时启动，不能拿它覆盖护盾或位移本身的持续时间。
    const offset=add[1].match(/-?\d+(?:\.\d+)?(?:秒|帧)/)?.[0]
    const wait=offset?seconds(offset,p.fps):add[1].includes('一半')?selected.release/2:0
    const behavior=parseBehavior(add[2])!
    const skill=createBlockSkill(behaviorNames[behavior.kind])
    skill.sound='off'
    skill.color=behavior.kind==='shield'?'#9fafff':'#81eed2'
    draft=attachNode(p,selectedId,'start',{skill,behavior},{wait})
  }else{
    const [,name,absolute,direction,amount]=edit!
    const kind=parseBehavior(name)!.kind
    const matches=graph.edges.filter(e=>e.when==='start'&&graph.behaviors?.[e.to]?.kind===kind)
    const picked=matches.find(e=>e.to===selectedId)
    const local=matches.filter(e=>e.from===selectedId)
    if(!picked&&local.length>1)throw Error('有好几次'+name+'，请先点选要改的那一次')
    const edge=picked??local[0]
    if(!edge)throw Error('这招还没有从起手计时的'+name+'，请先点选对应的招式')
    let wait:number
    if(absolute)wait=seconds(absolute,p.fps)
    else{
      const earlier=direction==='提前'||direction==='早'
      const step=/[点些]/.test(amount)?Math.min(.1,earlier?edge.wait:15-edge.wait):seconds(amount,p.fps)
      wait=(edge.wait*p.fps+(earlier?-step:step)*p.fps)/p.fps
    }
    if(wait===edge.wait)throw Error(name+'已经在这个时间了')
    draft=reviseGraph(p,graph.edges.map(e=>e===edge?{...e,wait}:e),graph.positions)
  }
  // 蓝图模式只执行 graph.edges。保留旧稿的 link，便于宿主往返原字段。
  for(const [i,s] of p.skills.entries())if(s.link)draft.skills[i].link={...s.link}
  return draft
}
