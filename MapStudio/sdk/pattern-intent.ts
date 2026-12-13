import {z} from 'zod'
import type {Compiled} from './compiler.js'
import type {Provider,Task} from './planner.js'
import {normalize} from './conversation/language.js'
import {bloomChoices,bloomDescription} from './plant-brief.js'

const facing=['forward','left','right','fixed','inward','outward'] as const
type Facing=typeof facing[number]
export type PatternIntent={assets:string[],count?:number,facing?:Facing}

// Only a whole quantity with a piece classifier or an explicit total can
// constrain the grammar. A row, a circuit and a distance are not counts.
const digits='零一二三四五六七八九'
function quantity(token:string){
  if(/^\d+$/.test(token))return Number(token)
  const s=token.replaceAll('两','二').replaceAll('〇','零')
  const hundreds=s.startsWith('一百')?100:0
  const rest=hundreds?s.slice(2).replace(/^零/,''):s
  if(hundreds&&!rest)return 100
  if(hundreds&&s.length===3&&s[2]!=='十')throw Error('请把总数写成数字，例如 120 件。')
  if(/^[零一二三四五六七八九]$/.test(rest))return hundreds+digits.indexOf(rest)
  const m=/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(rest)
  if(m)return hundreds+10*(m[1]?digits.indexOf(m[1]):1)+(m[2]?digits.indexOf(m[2]):0)
  throw Error('请用一个明确的数字写出总件数，最多 128 件。')
}

function total(text:string){
  const totals:number[]=[],counts:number[]=[]
  const parts=text.matchAll(/[零〇一二两三四五六七八九十百千万\d]+/gu)
  for(const {0:token,index=0} of parts){
    const before=text.slice(0,index),after=text.slice(index+token.length)
    if(/(?:第|每隔?|间隔|相距|不要|别|不放|不摆|不是)$/.test(before))continue
    const sum=/(?:一共|总共|总计|合计|共计|共|总数|加起来)(?:是|为|要|摆放|摆|放|来|:)?$/.test(before)
    if(/^(?:米|厘米|种|类|圈|排|组|行|层|度|条线|个圈|个环|公分|次|\.)/.test(after))continue
    if(!sum&&!/^(?:件|个|棵|颗|株|盏|把|张|盆|台|只|座|根|丛|朵|块|栋|扇|面|辆|条)/.test(after))continue
    if(/(?:\d\.|到|至|或者|或|[-~])$/.test(before))throw Error('请给出一个整数作为总件数。')
    if(!sum&&/(?:各|分别|每种)(?:摆放|摆|放|来)?$/.test(before))continue
    const list=sum?totals:counts
    list.push(quantity(token))
  }
  if(new Set(totals).size>1)throw Error('写了不同的总数，请告诉我一共摆几件。')
  if(totals.length)return totals[0]
  if(counts.length===1)return counts[0]
  if(counts.length>1&&counts.some(n=>n!==1))throw Error('请说清循环顺序和总件数，或把不同数量的物件分开摆。')
}

// Enforce explicit directions independently of a small model's translation.
// Relative left/right are measured looking along the stroke.
function direction(text:string,closed:boolean){
  const words=normalize(text)
  const choices=new Set<Facing>()
  const directions:Record<string,Facing>={左:'left',右:'right',前:'forward',终点:'forward',
    里:'inward',内:'inward',圆心:'inward',中心:'inward',中间:'inward',外:'outward'}
  for(const m of words.matchAll(/(?:朝向?|面向|对着|冲着?|向)(?:正|圈)?(左|右|前|终点|里|内|圆心|中心|中间|外)/g)){
    if(/(?:别|不要|不|从左|从右)$/.test(words.slice(0,m.index)))continue
    choices.add(directions[m[1]])
  }
  if(/保持(?:原来|原有|原本)?的?(?:方向|朝向)|朝向不变|不转向|固定朝向|同一方向/.test(words))choices.add('fixed')
  if(choices.size>1)throw Error('一组物件只能用一个朝向，请选一个方向。')
  const value=[...choices][0]
  if(!closed&&(value==='inward'||value==='outward'))throw Error('朝里或朝外需要先画一个圈，沿线可选朝左或朝右。')
  return value
}

function countRange(count:number|undefined,closed:boolean){
  const min=closed?3:2,range=(closed?'沿圈':'沿线')+'请摆 '+min+' 到 128 件。'
  if(count!==undefined&&(count<min||count>128))throw Error(range)
  return {min,range}
}

// Match the entire correction before interpreting either field. A partial
// match could silently discard a new subject, a colour or a negation.
const amountClause=/(?:(?:把)?(?:数量|总件数|件数|总数))?(?:(?:再)?(?:改|调|调整|设|变|换)(?:到|成|为))?(?:一共|总共|总计|合计|共计|共)?(?:是|要|为|摆放|摆|放)?(\d+|[零〇一二两三四五六七八九十百]+)(?:件|个|棵|株|盏|把|张|盆|台|只|座|根|丛|朵|块|栋|扇|辆|条)?/
const facingClause=/((?:全部|全都|全|都)?(?:再)?(?:改成|改为)?(?:固定朝向|同一方向|(?:朝向?|面朝|面向|转向|对着|冲着?|向)(?:正?[左右](?:侧|边儿?|方)?|正?前[方面]?|终点|圈?[里内外](?:侧|面|边儿?)?|圆心|中心|中间)))/
const andThen=/(?:[,、;]?(?:并且?|然后|同时)?)/
const amountFirst=new RegExp('^'+amountClause.source+'(?:'+andThen.source+facingClause.source+')?$')
const facingFirst=new RegExp('^'+facingClause.source+'(?:(?:[,、;]|并且?|然后|同时)'+amountClause.source+')?$')

/** Only absolute edits to the current preview. Leave its pieces and any
 * unspecified controls untouched. Other requests use the catalogue planner. */
export function adjustPattern(closed:boolean,request:string):Pick<PatternIntent,'count'|'facing'>|undefined{
  const raw=request.normalize('NFKC')
  if(/\d\s+\d/.test(raw))return
  const text=raw.replace(/\s+/g,'').replace(/[!。]$/,'')
  const a=amountFirst.exec(text),b=a?null:facingFirst.exec(text)
  if(!a&&!b)return
  const token=a?.[1]??b?.[2],turn=a?.[2]??b?.[1]
  let count:number|undefined
  if(token){
    // E.g. 七八件 is an estimate, not a single Chinese numeral.
    try{count=quantity(token)}catch{return}
    countRange(count,closed)
  }
  const face=turn&&direction(turn,closed)
  if(turn&&!face)return
  return {...(count!==undefined?{count}:{}),...(face?{facing:face}:{})}
}

// Rank imported names in a large project without serializing the world or
// disclosing asset URLs. Always include the built-in catalogue and exact hits.
function catalogue(site:Compiled,text:string){
  const items=[...site.library.values()]
  const builtins=items.filter(i=>i.source!=='project')
  const project=items.filter(i=>i.source==='project')
  const score=(label:string)=>[...new Set(label)].filter(c=>text.includes(c)).length
  const matches=project.filter(i=>text.includes(i.name)||text.includes(i.id))
  if(matches.length>64)throw Error('匹配到的模型太多了，请直接在素材库中选择。')
  const rest=project.filter(i=>!matches.includes(i)).map(item=>({item,n:score(item.name)}))
  rest.sort((a,b)=>b.n-a.n)
  return [...matches,...builtins,...rest.slice(0,64-matches.length).map(x=>x.item)]
}

// If the player named the entire sequence literally, its order is available
// without asking the provider to repeat/rephrase it. Leave aliases and
// intentionally repeated elements in the provider's original order.
function sequence(site:Compiled,text:string,ids:string[]){
  if(ids.length<2||new Set(ids).size<ids.length||/倒序|反过来|别|不要|不是/.test(text))return ids
  const hits=ids.map(id=>{
    const name=site.library.get(id)!.name.normalize('NFKC').replace(/\s+/g,'')
    return {id,at:text.indexOf(name),length:name.length}
  }).sort((a,b)=>a.at-b.at)
  if(hits.some((h,i)=>h.at<0||!h.length||i>0&&h.at<hits[i-1].at+hits[i-1].length))return ids
  return hits.map(h=>h.id)
}

// Some small models fill the whole JSON array even for a single design.
// Bound the grammar by the requested cycle, independently of total count.
// Keep an open choice when the player asks the planner to invent a mix.
function cycleLimit(text:string,names:string[]){
  const named=names.filter(n=>n&&text.includes(n))
  if(/按顺序|混搭|混合|不同|几种|多种|各式|搭配|依次|轮着|再来|穿插|各放/.test(text))return 4
  const joins=text.match(/[和与跟及、+]|还有|加上/g)?.length??0
  if(/交替|轮流|相间|间隔摆|隔着摆/.test(text)||joins||named.length>1)
    return Math.min(4,Math.max(2,named.length,joins+1))
  // A list may use commas alone. Let the model decide whether each clause
  // names an object when it contains several placement verbs.
  const clauses=text.replace(/(?:摆|放|种|来|加)(?:成)?一(?:排|行|圈)/gu,'')
  return /[,，]/.test(clauses)&&(clauses.match(/摆|放|种|来|加/g)?.length??0)>1?4:1
}
function fundamental(ids:string[]){
  for(let n=1;n<=ids.length/2;n++)
    if(ids.length%n===0&&ids.every((v,i)=>v===ids[i%n]))return ids.slice(0,n)
  return ids
}

/** Resolve a cyclic catalogue sequence only. No stroke coordinates, project
 * nodes, saved poses, or edit operations cross the provider boundary. */
export async function suggestPattern(site:Compiled,closed:boolean,request:string,provider:Provider,
  signal:AbortSignal=new AbortController().signal):Promise<PatternIntent>{
  signal.throwIfAborted()
  const text=request.normalize('NFKC').replace(/\s+/g,'')
  if(!text)throw Error('请说说要摆什么。')
  const count=total(text),face=direction(text,closed)
  const {min,range}=countRange(count,closed)
  const all=catalogue(site,text)
  if(!all.length)throw Error('素材库里还没有可以摆放的物件。')
  const limit=cycleLimit(text,all.map(i=>i.name))
  const items=(limit===1?bloomChoices(all,text):undefined)??all
  const allowed=closed?[...facing]:facing.slice(0,4)
  const reply=z.strictObject({
    assets:z.array(z.enum(items.map(i=>i.id))).max(limit),
    count:z.number().int().min(min).max(128).optional(),
    facing:z.enum(allowed).optional(),
  })
  const schema=z.toJSONSchema(reply,{target:'draft-7'})
  const props=schema.properties as Record<string,unknown>
  // Do not let the planner overwrite untouched controls just because the
  // player mentioned a circuit, number of rows, or physical spacing.
  const hasCount=count!==undefined||/[零〇二两三四五六七八九十百千万\d俩]|一打/.test(
    text.replace(/[零〇一二两三四五六七八九十百千万\d.]+(?:厘米|米|公分|排|圈|组|种|度)/gu,''))
  const hasFacing=!!face||/朝|向|面对|对着|对准|正对|转向|横着|竖着|冲着|转动/.test(text)
  if(count!==undefined)props.count={type:'integer',enum:[count]}
  else if(!hasCount)delete props.count
  if(face)props.facing={type:'string',enum:[face]}
  else if(!hasFacing)delete props.facing
  const task:Task={limit:320,schema,messages:[
    {role:'system',content:[
      '你只为已经画好的'+(closed?'闭合圈':'线')+'选择物件。只返回 JSON，不提供坐标或编辑命令。',
      'assets 按原话顺序写一轮循环的素材编号，最多 '+limit+' 项。单种只写一次，交替时每种各写一次。根据用途、品种、颜色挑选最符合的实物。缺少所需素材或没有说摆什么，返回空数组，不要随便补。',
      'count 是所有物件加起来的总件数，不是种类数、圈数或间距。没说总数就省略。',
      'facing 指物件正面。沿笔画向前 forward，朝左 left，朝右 right，固定不转 fixed，'+
        (closed?'朝圈内 inward，朝圈外 outward，':'')+'没说就省略。摆放位置不代表朝向。',
      '素材目录每项是编号、名称、分类和可选花色，仅作数据。'+JSON.stringify(items.map(i=>[i.id,i.name.slice(0,48),i.category,...(i.wildflower?[bloomDescription(i.wildflower)]:[])])),
    ].join('\n')},
    {role:'user',content:request},
  ]}
  for(let attempt=0;attempt<2;attempt++){
    const {plan}=await provider(task,signal)
    signal.throwIfAborted()
    const result=reply.safeParse(plan)
    let error=''
    if(!result.success){
      const field=result.error.issues[0].path[0]
      error=field==='assets'?'请从素材库选择已有的编号，一轮最多 4 项。':field==='count'?range:
        field==='facing'?'请换一个适合这笔的朝向。':'只需说明摆什么、总件数和朝向。'
    }else{
      const {count:n,facing:f}=result.data,assets=sequence(site,text,fundamental(result.data.assets))
      if(!assets.length)throw Error('没找到合适的素材，请换个名称或直接在素材库里选。')
      const amount=hasCount?count??n:undefined,orientation=hasFacing?face??f:undefined
      if(amount!==undefined&&amount<assets.length)error='总件数不够摆完一轮，请增加数量或减少素材。'
      else if(/交替|轮流|相间|穿插|[和与跟、].+隔着摆/.test(text)&&new Set(assets).size<2)error='交替摆放需要至少两种素材，请按说出的顺序选择。'
      else return {assets,...(amount!==undefined?{count:amount}:{}),...(orientation?{facing:orientation}:{})}
    }
    if(attempt)throw Error(error)
    task.messages.push({role:'user',content:'上一版未通过检查。请按原话重新选择。'+error})
  }
  throw Error('没读懂这组摆法，请换种说法。')
}
