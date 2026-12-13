import {z} from 'zod'
import type {Provider} from './planner.js'
import {buildingSchema,surfaceIds} from './model.js'
import {surfaces} from './library.js'
import {quotedMaterial} from './material-terms.js'

// The location survey and the building schedule answer different questions.
// Keep the second pass independent of any guessed road or object count.
const quote=z.string().max(64)
const schedule=z.strictObject({
  different:quote,
  storeys:quote,
  finish:quote,
  wall:z.enum(['未指定',...surfaceIds]),
  occupancy:z.enum(['成批货物或大型设备','日常起居或接待','未知']),
  only:quote,
})
export const floorCount=buildingSchema.shape.floors.unwrap()
const digits='零一二三四五六七八九'
function written(n:number){
  if(n<10)return digits[n]
  return (n>=20?digits[Math.floor(n/10)]:'')+'十'+(n%10?digits[n%10]:'')
}

// Validate the complete quantity against the source. Do not turn "十二层"
// into "二层", an ordinal into a count, or a row length into a storey count.
export function quotedFloors(text:string,quote:string){
  const token=quote.trim()
  const match=/^([零一二两三四五六七八九十\d]+)\s*层$/u.exec(token)
  if(!match||!text.includes(token))return
  const i=text.indexOf(token)
  if(/[第零一二两三四五六七八九十百\d.]\s*$/u.test(text.slice(0,i)))return
  const count=match[1].replace('两','二')
  for(let n=1;n<=(floorCount.maxValue??80);n++)if(count===String(n)||count===written(n))return n
}

export function sourceWords(text:string){
  return Array.from(new Intl.Segmenter('zh',{granularity:'word'}).segment(text))
    .filter(s=>s.isWordLike).map(s=>s.segment)
}

export async function readBuildingBrief(request:string,provider:Provider,signal:AbortSignal,primary=''){
  // A constrained decoder may translate a quote into an internal material ID.
  // Offer only tokens the author actually wrote, plus an explicit abstention.
  const words=sourceWords(primary)
  const counts=Array.from(request.matchAll(/[零一二两三四五六七八九十\d]+\s*层/gu),m=>m[0])
    .filter(t=>quotedFloors(request,t)!==undefined)
  const source=schedule.extend({
    storeys:z.enum([...new Set(['',...counts])]),
    finish:z.enum([...new Set(['',...words])]),
  })
  const reply=await provider({limit:190,schema:z.toJSONSchema(source,{target:'draft-7'}),messages:[
    {role:'system',content:`只检查新建筑。摘录必须出自中文原文，没有时填空字符串。different 仅摘录第二组不同建筑的要求，没有或同类填空字符串。
storeys 只摘录楼层总数，数字连同单位“层”，不要写栋数、楼层编号和层高。
finish 抄录墙体的材料，包括房屋称呼中写明的材料。不要把屋面、路面当墙面。wall 用材料代号，普通砖砌用 brick。材料对照 ${Object.entries(surfaces).map(([k,v])=>v+'='+k).join('，')}。
occupancy 结合建筑用途判断室内通常装什么。存货、装卸、存放机器选成批货物或大型设备，供人居住、休闲或办公选日常起居或接待。
only 仅在用户只要建造一座楼、没有要求新建道路或另放物件时摘录带数量和建筑名称的原话。用途描述不算额外物件。其他情况必须留空。`},
    {role:'user',content:request},
  ]},signal)
  signal.throwIfAborted()
  const v=schedule.parse(reply.plan)
  const cited=(x:string)=>!!x.trim()&&request.includes(x)
  // A shorter quote from the same noun phrase is not a second group.
  if(new Set(counts.map(t=>quotedFloors(request,t))).size>1)return
  if(cited(v.different)&&!primary.includes(v.different))return
  const wall=words.includes(v.finish)?quotedMaterial(v.finish):undefined
  return {floors:counts.includes(v.storeys)?quotedFloors(request,v.storeys):undefined,wall,
    storage:v.occupancy==='成批货物或大型设备',only:cited(v.only)}
}
