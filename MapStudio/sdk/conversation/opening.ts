import {z} from 'zod'
import {actionSchema,hasDoorFrame,instructionSchema,skySchema,terrainSchema,
  type Action,type Compiled,type Provider,type Task,type World} from '../index.js'
import {chooseLot,porchLight} from './lot.js'
import {fieldWords} from './guard.js'

/** Only a pristine unscoped start can interpret a setting as part of a new
 * composition. An empty project with a sculpted landscape is not pristine. */
const terrain=terrainSchema.parse({profile:'weathered',gradeEntries:true})
const sky=skySchema.parse({})
export function atStart(w:World){
  return !w.nodes.length&&!w.boards.length&&!w.assets.length&&!w.cameras.length&&!w.story&&
    JSON.stringify(w.terrain)===JSON.stringify(terrain)&&JSON.stringify(w.sky)===JSON.stringify(sky)
}

// Place and atmosphere cues open separate questions. The provider must
// distinguish a site from material, a road from a neighbouring landmark,
// and the setting from a request to adjust the weather alone.
function evidence(text:string){
  const location=text.match(/海(?:岸|边|滨|湾|岛)|海上|岛屿?|港口|码头|沙滩|山(?:脚|下|腰|上|顶|间|脊|谷|坡|地|里)|丘陵|坡(?:地|上|下|顶)|峡谷|盆地|沙漠|沙丘|高地|起伏/)?.[0]
  const forest=text.match(/(?:树|密|丛|森|松|竹|枫|桦|针叶|阔叶)?林(?:子|地|间|中|里)?|树丛|树群/)?.[0]
  const route=text.match(/(?:小|大|马|公|道)?路|小径|步道/)?.[0]
  const weather=fieldWords(text.replace(/风格|风貌|风景|方位|[古画和欧日汉中工业]风|干道|干线/g,'')).filter(k=>Object.hasOwn(sky,k))
  const flanking=/(?:两|双)(?:侧|边)|各一(?:边|侧)/.test(text)
  const positioned=/坐标|[东西南北左右]|正中|中心|[\d.]+米/.test(text)
  return {location,forest,route,weather,flanking,positioned}
}

const subject=z.strictObject({
  architecture:z.string(),
  buildings:z.number().int().min(0).max(256),
  elevation:z.enum(['不限','低处','高处','水边']),
  roads:z.number().int().min(0).max(256),
})
export type OpeningBrief=ReturnType<typeof evidence>&z.infer<typeof subject>

export async function readOpening(text:string,provider:Provider,signal:AbortSignal){
  // A precise scale, explicitly limited change or a relational route needs
  // the full grammar. Never impose the starter dimensions on such a request.
  if(/只|仅|限制|地图大小|边长|比例|\d+(?:\.\d+)?米|门前|门口/.test(text))return {}
  const cues=evidence(text)
  if(!cues.location&&!cues.route&&!cues.forest&&!cues.weather.length)return {}
  if(!/在|的|上|下|里|中|边|旁|面|周围|一带|附近|有|想/.test(text))return {}
  const result=await provider({schema:z.toJSONSchema(subject,{target:'draft-7'}),limit:160,messages:[
    {role:'system',content:`统计需要新建的房屋。architecture 必须从原文摘录房屋建筑的名称或用途。buildings 为实际需要建的总栋数。每栋门窗灯具不算单独建筑。单栋填1，两边各有一个填2。没有提到建筑，或只提到器物、桥、路或植物时，architecture 留空且 buildings 填0。elevation 是建筑所在的相对高低或水边，缺省不限。roads 是明确要求的道路条数，无则填0。`},
    {role:'user',content:text},
  ]},signal)
  signal.throwIfAborted()
  const read=subject.safeParse(result.plan)
  if(!read.success){
    // A provider that returned an ordinary plan can still use the ordinary
    // checks. This cannot grant permission to modify global settings.
    return {direct:{...result,plan:instructionSchema.parse(result.plan)}}
  }
  const info=read.data
  if(info.buildings<1||info.buildings>12||info.roads>12)return {}
  // Atmospheric words alone cannot license construction. Require a distinct
  // subject quote if no spatial cue ties the object to the new site.
  if(!cues.location&&!cues.forest&&!cues.route&&(!info.architecture||
    !text.includes(info.architecture)||fieldWords(info.architecture).some(k=>cues.weather.includes(k))))return {}
  if(!cues.location&&!cues.forest&&!cues.weather.length&&(!cues.route||!info.roads))return {}
  return {brief:{...info,...cues}}
}

// Pull permitted variants and vocabulary from the primary planner rather
// than teaching the model a second catalogue or a second coordinate system.
type Field=Record<string,any>
function sectionsFor(info:OpeningBrief,site:Compiled,task:Task){
  const options:Field[]=structuredClone((task.schema.properties as Field).actions.items.oneOf)
  const variant=(key:Action['action'])=>options.find(o=>o.properties.action.const===key)!
  const fields:Field={summary:{type:'string'}}
  const hints=['按各部分分开填写。不要重复同一物件。名称使用简短中文，summary 用一句话描述实际搭建。']
  if(info.location){
    const coast=/海|岛|港口|码头|滩/.test(info.location)
    const land=variant(coast?'coast':'land')
    land.properties.span={type:'integer',enum:[site.world.terrain.span]}
    if(!coast)land.properties.form.enum=land.properties.form.enum.filter((v:string)=>v!=='plane')
    fields.terrain=land
    hints.push('terrain 对应「'+info.location+'」，保持地图尺寸。海岸用 shore、岛屿用 island，丘陵 hills，山谷 valley，山脊 ridge，盆地 basin，沙丘 dunes。给出正的起伏高度和足够草量。')
  }
  if(info.weather.length){
    const weather=variant('sky')
    weather.required=['action',...info.weather]
    for(const k of Object.keys(weather.properties))if(!weather.required.includes(k))delete weather.properties[k]
    fields.weather=weather
    hints.push('weather 填明确要求的新值，雾 haze 为0至1，冷暖 warmth 为-1至1，hour 为24小时制。')
  }
  if(info.route&&info.roads){
    const path=variant('path')
    fields.routes={type:'array',minItems:info.roads,maxItems:info.roads,items:path}
    hints.push('routes 给出明确要求的道路。普通路用 road，points 端点用中文方位。方向相对的两个点就能贯穿场地。')
  }
  const build=variant('build')
  for(const key of ['along','side','gap','count'])delete build.properties[key]
  build.required.push('entry')
  fields.structures={type:'array',minItems:info.buildings,maxItems:info.buildings,items:build}
  hints.push('structures 逐栋设置。按实际用途决定样式与用材。at 用 [X,Z] 百分数，中心 [50,50]。每栋各自选址。默认让人能从正门进去 entry=front，封闭用 closed，两面开门用 through。frame 选 timber 木构、beam 框架、portal 大跨高窗、arch 石拱或 glass 玻璃。残墙 ruin 或柱廊 colonnade 只能用 closed。glow 窗光、detail 细节度、stepped 收分均为0到1。')
  if(info.forest){
    const scatter=variant('scatter')
    scatter.properties.assets.items.enum=[...site.library.values()].filter(i=>i.category==='树木').map(i=>i.id)
    fields.woods=scatter
    hints.push('woods 用树木布置「'+info.forest+'」。density 是每百平方米株数，spacing 为最小间距米数。省略范围时自动为整片树林预留边界。')
  }
  fields.items={type:'array',items:{oneOf:['place','light','shape','scatter','plant','arrange'].map(s=>variant(s as Action['action']))}}
  hints.push('items 只放明确要求的其他小物。没有就填空数组。不可重复建筑、道路和已有的自然环境。')
  return {fields,hints}
}

function unpack(raw:unknown,fields:Field,site:Compiled,info:OpeningBrief){
  const data=z.record(z.string(),z.unknown()).parse(raw)
  if(Object.keys(data).some(k=>!Object.hasOwn(fields,k)))throw Error('只填写要求的分区。')
  const actions:Action[]=[]
  for(const key of Object.keys(fields)){
    if(key==='summary')continue
    const spec=fields[key],part=data[key]
    const list=spec.type==='array'?part:[part]
    if(!Array.isArray(list)||list.length<spec.minItems||list.length>spec.maxItems)throw Error(key+' 数量不对。')
    for(const item of list){
      const a=actionSchema.parse(item),allowed=spec.items??spec
      if(!(allowed.oneOf??[allowed]).some((o:Field)=>o.properties.action.const===a.action))throw Error(key+' 里出现了别的动作。')
      if(a.action==='build'){
        if(a.count!==undefined||a.along!==undefined||!a.entry||!a.at)throw Error('单独给出每栋建筑的位置和入口。')
        if(!hasDoorFrame(a.frame)&&a.entry!=='closed')throw Error('frame='+a.frame+' 只能使用 entry=closed，如需入口请换用完整门框。')
      }
      if(a.action==='sky'&&(Object.keys(a).some(k=>!Object.hasOwn(spec.properties,k))||
        spec.required.some((k:string)=>!Object.hasOwn(a,k))))throw Error('仅填写所需天气属性。')
      if((a.action==='land'||a.action==='coast')&&(a.span!==site.world.terrain.span||!a.relief||!a.form||a.form==='plane'))throw Error('保持地图大小并给出正的地形起伏。')
      if(key==='woods'&&a.action==='scatter'&&a.assets.some(id=>site.library.get(id)?.category!=='树木'))throw Error('树林要有乔木。')
      actions.push(a)
    }
  }
  const houses=actions.filter(a=>a.action==='build'),routes=actions.filter(a=>a.action==='path')
  if(info.flanking&&!info.positioned&&routes.length===1&&houses.length===2){
    // Position the structures by their relation, not by side effects of
    // clearing a road footprint that the model happened to overlap.
    for(const [i,h] of houses.entries()){
      h.along=routes[0].name
      h.side=i?'right':'left'
      delete h.at
    }
  }
  if(houses.length===1){
    const house=houses[0],ground=actions.find(a=>a.action==='land'||a.action==='coast')
    if(ground&&!routes.length&&!info.positioned){
      const at=chooseLot(site.world,ground,house,info.elevation)
      if(at)house.at=at
    }
    const lamps=actions.filter(a=>a.action==='light')
    if(lamps.length===1)porchLight(house,lamps[0],site.world.terrain.span)
  }
  return instructionSchema.parse({summary:data.summary,actions})
}

/** Enforce a shared two-attempt budget for schema and interpretation
 * errors. Retain the provider's own reply, never fabricate a correction. */
export function composeOpening(info:OpeningBrief,site:Compiled,provider:Provider):Provider{
  let attempts=0
  return async(input,signal)=>{
    const {fields,hints}=sectionsFor(info,site,input)
    const schema={type:'object',properties:fields,required:Object.keys(fields),additionalProperties:false}
    const messages=input.messages.map((m,i)=>i?m:{...m,content:String(m.content)+'\n本次按下列分区填写，替代 actions 列表。\n'+hints.join('\n')})
    while(attempts<2){
      ++attempts
      const answer=await provider({...input,schema,messages:messages.slice()},signal)
      signal.throwIfAborted()
      try{return {...answer,plan:unpack(answer.plan,fields,site,info)}}
      catch(error){
        if(attempts===2)throw error
        messages.push({role:'assistant',content:JSON.stringify(answer.plan)},
          {role:'user',content:'请只修正这个问题，按要求的分区重新生成。'+String(error).slice(0,500)})
      }
    }
    throw Error('没有找到合适的布局。')
  }
}
