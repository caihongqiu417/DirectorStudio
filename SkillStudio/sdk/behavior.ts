import {z} from 'zod'
import type {Movement} from './movement.js'
export type Behavior=(Movement&{travel?:'through'|'return'})|{kind:'shield'|'delay',duration:number}
export const behaviorNames={dash:'突进',blink:'闪现',return:'回身',launch:'击飞',push:'击退',shield:'护盾',delay:'等待'}
export type Kind=keyof typeof behaviorNames
const duration=z.number().positive().max(15)
export const behaviorSchema:z.ZodType<Behavior>=z.union([
  z.strictObject({kind:z.enum(['shield','delay']),duration}),
  z.strictObject({kind:z.enum(['dash','return','blink','launch','push']),duration,distance:z.number().min(0).max(24),height:z.number().min(0).max(6),travel:z.enum(['through','return']).optional()}).refine(v=>!v.travel||v.kind==='dash')
])
export function makeBehavior(kind:Kind):Behavior{
  if(kind==='shield'||kind==='delay')return {kind,duration:kind==='shield'?2:.5}
  return {kind,duration:kind==='blink'?.18:kind==='return'?.9:kind==='launch'?.73:.42,
    distance:kind==='launch'?.4:kind==='push'?1.8:3.4,height:kind==='launch'?1.5:0}
}
export function parseBehavior(text:string):Behavior|undefined{
  const kind=(Object.keys(behaviorNames) as Kind[]).find(k=>text.includes(behaviorNames[k]))??
    (/冲刺|向前冲/.test(text)?'dash':/跃迁|瞬移/.test(text)?'blink':/护罩|护体/.test(text)?'shield':/停顿|延时/.test(text)?'delay':undefined)
  if(!kind)return
  const b=makeBehavior(kind)
  const s=text.match(/(\d+(?:\.\d+)?)\s*秒/),d=text.match(/(\d+(?:\.\d+)?)\s*米/)
  if(s)b.duration=Number(s[1])
  if(d&&'distance' in b){if(b.kind==='launch')b.height=Number(d[1]);else b.distance=Number(d[1])}
  const parsed=behaviorSchema.safeParse(b)
  if(!parsed.success)throw Error('请检查持续时间或距离')
  return parsed.data
}
