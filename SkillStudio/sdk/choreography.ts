import {literals} from './author.js'
import {behaviorNames,behaviorSchema,parseBehavior,type Behavior} from './behavior.js'
import {createBlockSkill} from './blocks.js'
import {graphOf,reviseGraph} from './board.js'
import {fields,modify,skillSchema,type Project} from './document.js'
import type {GraphEdge} from './graph.js'

type Draft={project:Project,selectedId:string}
type Trigger=GraphEdge['when']|'parallel'
type Clause={text:string,trigger?:Trigger,wait:number}
type Source=Pick<GraphEdge,'from'|'when'|'wait'>

// 只转带单位的数，保留技能名、颜色和量词供 literals 处理。
function normalize(text:string){
  return text.normalize('NFKC').replace(/\n/g,',').replace(/\s+/g,'')
    .replace(/[,;。]?(?:其余|其他)(?:部分|段落|段)?(?:都|保持)?(?:不变|别动|不要动)[。!]?$/,'')
    .replace(/[,;。]?(?:无伤害|不要伤害|不造成伤害)[。!]?$/,'')
    .replace(/两(?=米|秒|段|招|步|个节点)/g,'二').replace(/半(?=米|秒)/g,'0.5')
    .replace(/[零一二三四五六七八九十]+(?:点[零一二三四五六七八九]+)?(?=米|秒|段|招|步|个节点)/g,value=>{
      const digits=value.replace(/[零一二三四五六七八九]/g,c=>String('零一二三四五六七八九'.indexOf(c)))
      return digits.replace(/(\d)?十(\d)?/,(_,a,b)=>(a??'1')+(b??'0')).replace('点','.')
    }).replace(/(\d+)毫秒/g,(_,ms)=>String(Number(ms)/1000)+'秒')
    .replace(/(?:加|开|套)盾/g,'加护盾').replace(/延迟|等候|等(?=[\d.]+秒)/g,'等待')
}

const behaviorWord=new RegExp([...Object.values(behaviorNames),'冲刺','向前冲','跃迁','瞬移','护罩','护体','停顿','延时'].join('|'))
const triggers:Record<string,Trigger>={
  命中后:'contact',命中时:'contact',命中则:'contact',接触后:'contact',击中后:'contact',打中后:'contact',
  落空后:'miss',落空时:'miss',落空则:'miss',未命中:'miss',没命中:'miss',否则:'miss',
  生效后:'active',生效时:'active',出手时:'release',释放时:'release',出手后:'release',
  然后:'finish',接着:'finish',随后:'finish',最后:'finish',收势后:'finish',结束后:'finish',
  同时:'parallel',并且:'parallel',
}
const boundary=new RegExp('('+Object.keys(triggers).join('|')+')','g')

function clauses(input:string):Clause[]|undefined{
  const text=input.replace(/(未命中|没命中)(?:时|后|则)/g,'$1')
    .replace(/(?:如果|若)(?=命中|未命中|没命中|落空)/g,'')
    .replace(/(命中|落空)(?=就|加护盾|击飞|击退|冻结|减速)/g,'$1后')
    .replace(/(命中|落空|接触|出手|生效)后?(\d+(?:\.\d+)?)秒(?:后再?|再)/g,'$1后$2s')
    .replace(/(秒|米|突进|闪现|冲刺|瞬移|回身|击飞|击退|横扫)(?:后再?|再)(?=[^,。;])/g,'$1然后')
    .replace(/(等待\d+(?:\.\d+)?秒)(?=击退|击飞|加护盾|闪现|回身|突进)/g,'$1然后')
    .replace(/(?:并|和|与)(?=(?:加|开|套|给自己加)?(?:护盾|击退|击飞|冻结|冰冻|减速|定身|沉默|加速))/g,'同时')
    .replace(boundary,',$1').replace(/[,;。]+(?=持续|时长|高度|距离|半径|范围|扩散)/g,'')
  const result:Clause[]=[]
  let trigger:Trigger|undefined
  for(let part of text.split(/[,;。]+/).filter(Boolean)){
    const token=Object.keys(triggers).find(key=>part.startsWith(key))
    if(token){
      if(trigger&&triggers[token]!=='parallel')return
      trigger??=triggers[token]
      part=part.slice(token.length)
      if(!part)continue
    }
    const delay=part.match(/^(\d+(?:\.\d+)?)s/)
    part=part.slice(delay?.[0].length??0).replace(/^(?:先|再|并)/,'')
    if(!part)return
    result.push({text:part,trigger,wait:delay?Number(delay[1]):0})
    trigger=undefined
  }
  return trigger?undefined:result
}

function adjust(p:Project,id:string,old:Behavior,text:string):Draft|undefined{
  const named=parseBehavior(text)
  if(!named&&/冻结|定身|减速|加速|沉默|蓄力|出手|射程|拖尾|冷却|扩散|范围|半径/.test(text))return
  const meters=text.match(/(\d+(?:\.\d+)?)米/),seconds=text.match(/(\d+(?:\.\d+)?)秒/)
  const farther=/远一?点|远一?些/.test(text),nearer=/近一?点|近一?些/.test(text)
  const higher=/高一?点|高一?些/.test(text),lower=/低一?点|低一?些/.test(text)
  const longer=/久一?点|长一?点/.test(text),shorter=/短一?点/.test(text)
  if(!named&&!meters&&!seconds&&!farther&&!nearer&&!higher&&!lower&&!longer&&!shorter)return
  if(p.locks.some(l=>l.id===id&&l.part==='casting'))throw Error('释放规则已锁定')
  const replace=named&&named.kind!==old.kind
  const value={...(replace?named:old)}
  if(seconds)value.duration=Number(seconds[1])
  else if(longer||shorter)value.duration+=longer ? .25 : -.25
  if(meters||farther||nearer||higher||lower){
    if(!('distance' in value))throw Error('这一段没有位移距离')
    if((higher||lower||text.includes('高度'))&&value.kind!=='launch')throw Error('请选中击飞节点调整高度')
    const key=value.kind==='launch'&&!/距离|水平/.test(text)&&!farther&&!nearer?'height':'distance'
    value[key]=meters?Number(meters[1]):value[key]+(farther||higher ? .5 : -.5)
  }
  const parsed=behaviorSchema.safeParse(value)
  if(!parsed.success)throw Error('请检查行为的距离、高度或时长')
  const base=replace?modify(p,id,{name:behaviorNames[value.kind]}):p
  const graph=p.graph!
  return {project:{...base,graph:{...graph,behaviors:{...graph.behaviors,[id]:parsed.data}}},selectedId:id}
}

/** 只处理能落成行为节点的描述。返回独立草案，确认与撤销交给宿主。 */
export function choreograph(p:Project,text:string,selectedId?:string):Draft|undefined{
  let input=normalize(text)
  if(!input||/不要|取消|删掉|去掉|移除|不再/.test(input))return
  const ordinal=input.match(/^(?:请|只|把|将|让)*第(\d+)(?:段|步|招|个节点)的?/)
  const selected=ordinal?p.skills[Number(ordinal[1])-1]:p.skills.find(s=>s.id===selectedId)
  const old=selected&&p.graph?.behaviors?.[selected.id]
  if(!old&&!behaviorWord.test(input))return
  if((ordinal||selectedId)&&!selected)throw Error('找不到指定的节点')
  if(ordinal)input=input.slice(ordinal[0].length).replace(/^后/,'然后')
  if(/-\d+(?:\.\d+)?(?:秒|米)/.test(input))throw Error('距离和时长不能为负数')
  const parts=clauses(input)
  if(!parts?.length)return
  if(old&&parts.length===1&&!parts[0].trigger)return adjust(p,selected!.id,old,parts[0].text)
  if(!behaviorWord.test(input)||ordinal&&!parts[0].trigger)return

  const graph=graphOf(p),edges=[...graph.edges],behaviors={...graph.behaviors}
  let draft=p,first:string|undefined,previous=selected?.id,action=parts[0].trigger?previous:undefined
  let sibling:Source|undefined,branch:Source|undefined
  for(const part of parts){
    const {trigger,text,wait}=part
    const behavior=parseBehavior(text)
    let source:Source|undefined
    if(trigger==='parallel'&&sibling)source={...sibling}
    else if(trigger||first||wait){
      const when=trigger==='parallel'?'release':trigger??'finish'
      // 击飞、护盾等分支不抢走原技能的命中/落空判断。
      const outcome=when==='contact'||when==='miss'
      const opposite=outcome&&branch&&when!==branch.when
      const from=opposite?branch!.from:outcome||when==='active'?action??previous:previous
      if(!from)throw Error('请先选择触发这一段的节点')
      source={from,when,wait}
      // 命中分支本身也可能是一次新施放。紧接的“否则”仍判断最初那次接触。
      if(outcome)branch=opposite?undefined:source
    }
    const base=createBlockSkill('新技能')
    const values=literals({base,text,creating:true})
    const cast=values.action||values.shape||values.pattern||values.path||values.count
    if(!behavior&&!cast){
      // “命中后冻结两秒”写入实际产生接触的技能，不凭空增加一次施放。
      const id=source?.from
      if(!id||behaviors[id]||!values.effect||source?.when!=='contact'||source.wait)return
      const {effect,duration,stacks}=values
      draft=modify(draft,id,{effect,...duration!==undefined&&{duration},...stacks!==undefined&&{stacks}})
      sibling=source
      continue
    }
    if(draft.skills.length>=16)throw Error('本工程最多 16 段')
    if(behavior){
      base.name=behaviorNames[behavior.kind]
      base.color=values.color??(behavior.kind==='shield'?'#9fafff':behavior.kind==='delay'?'#ffb66e':'#81eed2')
      base.sound='off'
      behaviors[base.id]=behavior
    }else{
      const title=values.pattern==='sweep'?'近身光弧':values.pattern==='field'?'脚下法阵':fields.shape.options![values.shape??base.shape]
      const checked=skillSchema.safeParse({...base,...values,name:title,impact:true})
      if(!checked.success)throw Error('第 '+(draft.skills.length+1)+' 段的参数超出范围')
      Object.assign(base,checked.data)
      action=base.id
    }
    if(source)edges.push({...source,to:base.id,passive:source.when!=='finish'&&(!values.action||trigger==='parallel')})
    draft={...draft,skills:[...draft.skills,base]}
    sibling=source
    first??=base.id
    previous=base.id
  }
  if(!first)return
  const project=reviseGraph({...draft,graph:{...graph,behaviors}},edges,graph.positions)
  return {project,selectedId:first}
}
