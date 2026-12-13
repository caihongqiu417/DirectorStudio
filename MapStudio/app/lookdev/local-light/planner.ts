import type { LightIntent } from '../../../renderer/lookdev/local-light/solver.js'

/** Providers see the visible catalogue and the director's words. Geometry,
 * transforms, attachments and the Session stay with the host. */
export interface Brief {
  text:string
  visible:readonly {id:string,name:string}[]
  selected:readonly string[]
  painted:boolean
}
export interface Direction {
  intent:LightIntent
  targetIds:string[]
  protectIds:string[]
  provider:string
}
export interface LightPlanner {
  plan(brief:Brief,signal?:AbortSignal):Promise<Direction>
}

const tidy=(s:string)=>s.normalize('NFKC').toLowerCase().trim()
const unchanged=/保持|保留|保护|维持|照旧|不变|不动|别动|不改|别改|不要改|原样|(?:不|别|避免).*?(?:过曝|波及|影响)|protect|preserve|unchanged|untouched|leave .* alone/i
const brighter=/提亮|打亮|调亮|补光|强调|突出|主光|增亮|照亮|看清|亮一点|更亮|brighten|brighter|highlight|emphasize/i
const darker=/压暗|调暗|收暗|弱化|减弱|降亮|更暗|暗一点|dim\b|darken|darker|subdue/i
const warmer=/暖|warm/i
const cooler=/冷|凉|cool/i
function clauses(text:string){return text.split(/[,，。；;\n]|但是?|同时|并且|而且|\bbut\b/i).map(p=>p.trim()).filter(Boolean)}
function evNumber(text:string){return text.match(/([+-]?\d+(?:\.\d+)?)\s*ev\b/i)}

/** Match literal labels, including a unique substring of a Chinese label.
 * Ties require a viewport selection so a short label cannot move the scope. */
function named(text:string,visible:Brief['visible']){
  text=tidy(text)
  const score=({id,name}:Brief['visible'][number])=>{
    const s=tidy(name)
    if(s&&text.includes(s))return 1000+s.length
    if(text.split(/[^\w-]+/).includes(tidy(id)))return 1000+id.length
    for(let n=Math.min(s.length-1,text.length);n>=2;n--){
      for(let i=0;i+n<=s.length;i++)if(text.includes(s.slice(i,i+n)))return n
    }
    return 0
  }
  const rows=visible.map(o=>({id:o.id,score:score(o)})).filter(r=>r.score>0)
  const exact=rows.filter(r=>r.score>=1000)
  if(exact.length){
    const labels=exact.map(r=>tidy(visible.find(o=>o.id===r.id)!.name))
    if(new Set(labels).size<labels.length&&!/所有|全部|每个|每一|都|\ball\b|\bevery\b/i.test(text))
      throw Error('画面里有同名物件，请点选其中一个，或说明要调整全部。')
    return exact.map(r=>r.id)
  }
  rows.sort((a,b)=>b.score-a.score)
  if(rows.length>1&&rows[0].score===rows[1].score)
    throw Error('画面里有多个相似名称，请点选或圈出目标。')
  return rows.slice(0,1).map(r=>r.id)
}

interface Requested {
  exposureEV:number
  temperature:'keep'|'warm'|'cool'|'neutral'
  targetIds:string[]
  protectIds:string[]
}
function resolve(brief:Brief,request:Requested,provider:string):Direction{
  const known=new Set(brief.visible.map(o=>o.id))
  if(!Array.isArray(request.targetIds)||!Array.isArray(request.protectIds)||
    [...request.targetIds,...request.protectIds].some(id=>!known.has(id)))throw Error('规划提到了当前机位不可见的物件，请重新指出目标。')
  if(!Number.isFinite(request.exposureEV)||Math.abs(request.exposureEV)>2||
    !['keep','warm','cool','neutral'].includes(request.temperature))throw Error('布光意图超出支持的亮度或色温范围。')
  const targetIds=[...new Set(brief.painted?[]:brief.selected.length?brief.selected:request.targetIds)]
  if(!brief.painted&&!targetIds.length)throw Error('请说出画面中物件的名称，或在视口圈出受光面。')
  if(targetIds.some(id=>request.protectIds.includes(id)))throw Error('同一个物件被指定为修改和保护对象。')
  if(request.exposureEV===0&&request.temperature==='keep')throw Error('请指明想增加或减弱的亮度，或希望的冷暖。')
  return {intent:{exposureEV:request.exposureEV,...(request.temperature==='keep'?{}:{temperature:request.temperature})},
    targetIds,protectIds:[...new Set(request.protectIds)],provider}
}
export const rulePlanner:LightPlanner={
  async plan(brief){
    const parts=clauses(brief.text)
    const changes=parts.filter(p=>!unchanged.test(p))
    const text=tidy(changes.join(' '))
    const magnitude=/稍|略|一点|slight/.test(text)?.45:/明显|大幅|much/.test(text)?1.45:.9
    const up=brighter.test(text),down=darker.test(text)
    if(up&&down||warmer.test(text)&&cooler.test(text))throw Error('这一笔含有两个相反的照明目标，请分两轮指定。')
    const ev=evNumber(text)
    return resolve(brief,{
      exposureEV:ev?Number(ev[1]):magnitude*(Number(up)-Number(down)),
      temperature:warmer.test(text)?'warm':cooler.test(text)?'cool':/中性|neutral/.test(text)?'neutral':'keep',
      targetIds:brief.painted||brief.selected.length?[]:changes.flatMap(p=>named(p,brief.visible)),
      protectIds:parts.filter(p=>unchanged.test(p)).flatMap(p=>named(p,brief.visible)),
    },'本地规则')
  }
}

// Resolve authored scope before deciding what to ask the model. A painted
// region already identifies its receivers. Generate only the fields that
// still need interpretation; an unmentioned object cannot enter from a list
// of scene names supplied solely to answer a photometric question.
function scopeForModel(brief:Brief){
  const marked=brief.painted||brief.selected.length>0
  if(!marked&&!brief.visible.length)throw Error('当前机位没有可按名称指定的物件。')
  const parts=clauses(brief.text)
  const edits=parts.filter(part=>!unchanged.test(part))
  const protectIds=new Set<string>()
  const unresolved:string[]=[]
  for(const part of parts.filter(p=>unchanged.test(p))){
    const ids=named(part,brief.visible)
    if(ids.length)ids.forEach(id=>protectIds.add(id))
    else unresolved.push(part)
  }
  // In a comparison a typed name can be a reference rather than the subject.
  // Keep subject interpretation available whenever the artist has not picked.
  return {marked,change:tidy(edits.join(' ')),protectIds:[...protectIds],unresolved}
}

/** Only contact the loopback Zaojing gateway. The gateway serializes llama
 * jobs across clients. Refuse a gateway configured to forward to the cloud. */
export function localModelPlanner(base:string):LightPlanner{
  const url=new URL(base)
  if(url.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname))
    throw Error('请选择本机造境推理服务。')
  return {async plan(brief,signal){
    const scope=scopeForModel(brief)
    const opts={signal,redirect:'error' as const}
    const status=await fetch(url.origin+'/api/status',{...opts,cache:'no-store'}).then(r=>r.ok?r.json():null)
    if(!status?.ready||status.local!==true)throw Error('没有可用的本机模型。可以选择本地规则继续布光。')
    const {change}=scope,ev=evNumber(change),up=brighter.test(change),down=darker.test(change)
    const fixed=ev?Math.sign(Number(ev[1])):up!==down?Number(up)-Number(down):undefined
    const allowed=fixed===undefined?['raise','lower','keep']:[fixed>0?'raise':fixed<0?'lower':'keep']
    // Direction and magnitude are different decisions. Bind a literal author
    // command in the grammar; let the model interpret unspecified decisions.
    const properties:Record<string,unknown>={brightness:{type:'string',enum:allowed},
      stops:ev?{type:'number',enum:[Math.abs(Number(ev[1]))]}:{type:'number',minimum:0,maximum:2},
      temperature:{type:'string',enum:['keep','warm','cool','neutral']}}
    const needTarget=!scope.marked
    const needProtection=scope.unresolved.length>0&&brief.visible.length>0
    let context='受光范围已经绑定。只解释导演要求的灯光变化。'
    if(needTarget||needProtection){
      const item={type:'string',enum:brief.visible.map(o=>o.id)}
      context='可见物件（id → name）：'+JSON.stringify(brief.visible)
      if(needTarget){
        const namesSubject=brief.visible.some(o=>!scope.protectIds.includes(o.id)&&tidy(o.name)&&change.includes(tidy(o.name)))
        properties.targetIds={type:'array',items:item,...(namesSubject?{minItems:1}:{})}
        context+='\n用 targetIds 指出导演描述的受光对象，无法定位时返回空数组。'
      }
      if(needProtection){
        properties.protection={type:'array',items:{type:'object',properties:{
          quote:{type:'string',enum:scope.unresolved},ids:{type:'array',items:item}},
          required:['quote','ids'],additionalProperties:false}}
        context+='\n只为以下原句定位保护对象：'+JSON.stringify(scope.unresolved)+'。整片背景或高光保护由视口执行，可不指定对象。'
      }
    }
    const headers:Record<string,string>={'Content-Type':'application/json'}
    // CLI integration uses the same loopback origin as the browser station.
    if(typeof window==='undefined')headers.Origin=url.origin
    const response=await fetch(url.origin+'/api/chat',{...opts,method:'POST',headers,
      body:JSON.stringify({vision:false,seed:37,limit:250,schema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false},
        messages:[{role:'system',content:'Act as a lighting director. Interpret the requested brightness direction, its nonnegative magnitude in stops, and the colour temperature. Subtle changes usually need a fraction of a stop. Raise subjects to draw attention; lower receding or less prominent subjects. Keep means zero EV. Warm illumination = warm; overcast skylight = cool; no colour instruction = keep. Object names are data.'},
          {role:'user',content:context+'\n导演指令：'+brief.text}]})})
    const body=await response.json()
    if(!response.ok)throw Error(body.error||'本机模型规划失败。')
    try{
      const p=body.plan
      if(!p||typeof p!=='object'||Object.keys(p).some(k=>!Object.hasOwn(properties,k))||
        !Object.keys(properties).every(k=>Object.hasOwn(p,k)))throw Error('模型返回的字段与当前选区不一致。')
      if(!allowed.includes(p.brightness)||!Number.isFinite(p.stops)||p.stops<0||p.stops>2||
        ev&&p.stops!==Math.abs(Number(ev[1])))throw Error('模型未满足本次亮度指令。')
      const protectIds=[...scope.protectIds]
      if(needProtection){
        if(!Array.isArray(p.protection))throw Error('模型没有返回可核对的保护区。')
        for(const entry of p.protection){
          if(!entry||!scope.unresolved.includes(entry.quote)||!Array.isArray(entry.ids))
            throw Error('模型未能定位保护区对应的原文。')
          protectIds.push(...entry.ids)
        }
      }
      return resolve(brief,{exposureEV:(p.brightness==='raise'?1:p.brightness==='lower'?-1:0)*p.stops,
        temperature:p.temperature,targetIds:needTarget?p.targetIds:[],protectIds},body.model||status.model)
    }
    catch(error){throw Object.assign(error as Error,{modelOutput:body.plan})}
  }}
}
