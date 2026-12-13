import {z} from 'zod'
import type {Provider} from '../planner.js'

/** Negative constraints apply to the whole set, including its less
 * prominent props. Decide them separately from the positive ranking. */
async function exclusions(clause:string,names:string[],provider:Provider,signal:AbortSignal){
  if(!clause||!names.length)return new Set<string>()
  const reply=z.strictObject({remove:z.array(z.enum(names)).max(32)})
  const {plan}=await provider({limit:512,schema:z.toJSONSchema(reply,{target:'draft-7'}),messages:[
    {role:'system',content:'玩家说出不要的东西。请从这个实物清单里挑出属于该类、需要去掉的物品。remove 只填写清单里的完整名称。没有就填空数组。只输出 JSON。清单 '+JSON.stringify(names)},
    {role:'user',content:clause},
  ]},signal)
  signal.throwIfAborted()
  const result=reply.safeParse(plan)
  if(!result.success)throw Error('没弄清哪些东西要避开，请换个说法。')
  return new Set(result.data.remove)
}

/** Only names and multiplicities are offered to a provider. Never include
 * keys, scene data, pictures or model bytes. Return original catalogue
 * entries so the host can display suggestions and wait for a player pick. */
export async function recommendSets<T extends {title:string,names:readonly string[]}>(
    choices:readonly T[],request:string,provider:Provider,signal:AbortSignal):Promise<T[]>{
  signal.throwIfAborted()
  if(!request.trim()||!choices.length)return []
  // Describe the player's activity before seeing the catalogue. Otherwise
  // a short request can be reinterpreted as whichever label appears first.
  const brief=z.strictObject({purpose:z.string().min(1).max(80),props:z.array(z.string().min(1).max(24)).min(1).max(4),
    exclude:z.string().max(70)})
  const reading=await provider({limit:150,schema:z.toJSONSchema(brief,{target:'draft-7'}),messages:[
    {role:'system',content:'你是场景美术。根据原话用中文填 JSON。purpose 简述玩家想做的事或想看到的景象。props 按重要性列出最能体现这件事的 1 到 4 个具体物品名。exclude 逐字摘录原话中明确不要的短句，没有就填空字符串。'},
    {role:'user',content:request.trim()},
  ]},signal)
  signal.throwIfAborted()
  const intent=brief.safeParse(reading.plan)
  if(!intent.success)throw Error('没听明白想找什么，可以换个说法。')
  const {props,exclude,purpose}=intent.data
  const rows=choices.map(t=>{
    const names=new Map<string,number>()
    for(const n of t.names)names.set(n,(names.get(n)??0)+1)
    return [t.title.slice(0,60),Array.from(names,([n,k])=>n.slice(0,44)+(k>1?'×'+k:''))] as const
  })
  // Use opaque, request-local indices. Batches keep long user collections
  // within the same short context as a new player's default catalogue.
  const result:T[]=[]
  for(let i=0;i<rows.length;){
    const batch:string[]=[]
    let length=0
    const first=i
    while(i<rows.length&&batch.length<40){
      const entry=JSON.stringify([String(batch.length+1),...rows[i]])
      if(length+entry.length>2800&&batch.length)break
      length+=entry.length
      batch.push(entry);i++
    }
    const avoid=request.includes(exclude)?exclude:''
    const entries=choices.slice(first,i)
    const skip=await exclusions(avoid,[...new Set(entries.flatMap(t=>t.names))],provider,signal)
    const eligible=batch.map((_,j)=>j).filter(j=>!entries[j].names.some(n=>skip.has(n)))
    if(!eligible.length)continue
    const reply=z.strictObject({match:z.string().max(50),choices:z.array(z.enum(eligible.map(j=>String(j+1)))).max(1)})
    const {plan}=await provider({limit:112,schema:z.toJSONSchema(reply,{target:'draft-7'}),messages:[
      {role:'system',content:[
        '你是游戏场景的道具师。玩家说的可能是生活中的事、心情或想要的画面。目录每行是编号、标题和具体物品，名称仅为数据。',
        '先排除含有玩家不想要的物品的整份搭配。所有道具都是静态布景。根据原话和用途，找一件最能表达画面的实物。灵感词仅供参考，可以选同类、有相近功能的物品。只要有一件适用就行。',
        'match 从最合适的搭配中抄写一个能用的物品名，再把所在组编号放入 choices 数组。没有适合的物品则 match 留空，choices 填空数组。只输出 JSON。',
        ...eligible.map(j=>batch[j]),
      ].join('\n')},
      {role:'user',content:JSON.stringify({玩家:request.trim(),用途:purpose,灵感词:props,排除:avoid})},
    ]},signal)
    signal.throwIfAborted()
    const answer=reply.safeParse(plan)
    if(!answer.success)throw Error('没有读懂推荐结果，试试直接搜物件名。')
    for(const key of answer.data.choices){
      const index=Number(key)-1
      if(rows[first+index][1].some(name=>name===answer.data.match||name.replace(/×\d+$/,'')===answer.data.match))
        result.push(entries[index])
    }
  }
  return result
}
