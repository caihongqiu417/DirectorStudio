import {z} from 'zod'
import {musicSchema,noteSchema,parts,instruments,phases,loopSchema,type MusicRecipe} from './types.js'
import {planMusic} from './design.js'

const id=z.string().min(1).max(32), layer=z.enum(parts)
const gain=z.number().min(0).max(2),unit=z.number().min(0).max(1)
const change=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('level'),section:id.nullable(),layer,gain}),
  z.strictObject({op:z.literal('event'),kind:z.enum(phases),layer,gain}),
  z.strictObject({op:z.literal('phrase'),section:id,layer,notes:z.array(noteSchema).max(192)}),
  z.strictObject({op:z.literal('shape'),section:id,density:unit,gain}),
  z.strictObject({op:z.literal('voice'),layer,instrument:z.enum(instruments)}),
  z.strictObject({op:z.literal('loop'),...loopSchema.shape}),
  z.strictObject({op:z.literal('bpm'),value:z.number().min(48).max(180)}),
  z.strictObject({op:z.literal('mix'),key:z.enum(['room','master','humanize','response']),value:unit})
])
export const proposalSchema=z.strictObject({changes:z.array(change).max(32),unresolved:z.array(z.string().max(256)).max(20)})
export type Proposal=z.infer<typeof proposalSchema>
export type MusicProvider=(input:{text:string,base:MusicRecipe,schema:object,sectionId?:string})=>Promise<unknown>

// 只接受声明式 JSON。指定段落时，连全局参数也不允许模型改动。
export function applyMusicProposal(base:MusicRecipe,raw:unknown,sectionId?:string){
  const r=musicSchema.parse(base)
  const {changes,unresolved}=proposalSchema.parse(raw)
  if(sectionId!==undefined&&!r.sections.some(s=>s.id===sectionId))throw Error('选段不存在')
  for(const c of changes){
    if(sectionId!==undefined&&(!('section' in c)||c.section!==sectionId))throw Error('提案越过了指定段落')
    switch(c.op){
      case 'bpm':r.bpm=c.value;break
      case 'mix':r[c.key]=c.value;break
      case 'loop':r.loop={startBar:c.startBar,endBar:c.endBar};break
      case 'voice':r.layers[c.layer].instrument=c.instrument;break
      case 'event':{
        const mix=r.eventMix??={}
        mix[c.kind]={...mix[c.kind],[c.layer]:c.gain}
        break
      }
      default:{
        if(c.op==='level'&&c.section===null){r.layers[c.layer].gain=c.gain;break}
        const section=r.sections.find(s=>s.id===c.section)
        if(!section)throw Error('提案引用了不存在的段落')
        if(c.op==='level')section.mix[c.layer]=c.gain
        if(c.op==='phrase')section.notes[c.layer]=c.notes
        if(c.op==='shape'){section.density=c.density;section.gain=c.gain}
      }
    }
  }
  return {recipe:musicSchema.parse(r),unresolved}
}

export async function proposeMusic(text:string,base:MusicRecipe,provider?:MusicProvider,sectionId?:string){
  const r=musicSchema.parse(base)
  const idx=r.sections.findIndex(s=>s.id===sectionId)
  if(sectionId!==undefined&&idx<0)throw Error('选段不存在')
  const offline=()=>{
    const result=planMusic(text,r,sectionId)
    if(idx>=0){
      const local=result.recipe.sections[idx]
      if(!local||local.id!==sectionId||result.recipe.sections.length!==r.sections.length)
        return {recipe:r,unresolved:[text]}
      const only=structuredClone(r)
      only.sections[idx]=local
      if(JSON.stringify(only)!==JSON.stringify(result.recipe))return {recipe:r,unresolved:[text]}
    }
    return result
  }
  if(!provider)return {...offline(),source:'rules' as const}
  try{
    const raw=await provider({text,base:structuredClone(r),schema:z.toJSONSchema(proposalSchema),sectionId})
    return {...applyMusicProposal(r,raw,sectionId),source:'model' as const}
  }catch{
    return {...offline(),source:'rules' as const,warning:'模型未返回可用的范围内提案，已改用本机规则'}
  }
}
