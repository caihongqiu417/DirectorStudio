import {z} from 'zod'

export const parts = ['lead','pluck','bow','bass','drum','answer'] as const
export type Part = typeof parts[number]
export const partNames = {lead:'主旋律',pluck:'拨弦',bow:'弦群',bass:'低音',drum:'鼓组',answer:'应答'}
export const instruments = ['flute','horn','harp','felt','strings','finger','skin','electric','analog'] as const
export const phases = ['charge','release','contact','miss'] as const
export type Instrument = typeof instruments[number]
const level = z.number().min(0).max(2)
const unit = z.number().min(0).max(1)
const bar = z.int().min(0).max(128)
const layer = z.strictObject({instrument:z.enum(instruments), gain:level, pan:z.number().min(-1).max(1)})
// 段内起拍、MIDI 音高、按住的拍数、力度。鼓组用音高区别鼓皮、边击与沙锤。
export const noteSchema = z.tuple([z.number().min(0).max(64), z.int().min(24).max(96), z.number().min(.04).max(8), unit])
export type Note = z.infer<typeof noteSchema>
export const sectionSchema = z.strictObject({
  id:z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/), name:z.string().min(1).max(30),
  bars:z.int().min(1).max(16), density:unit, gain:level,
  mix:z.record(z.enum(parts),level),
  notes:z.record(z.enum(parts),z.array(noteSchema).max(192))
})
export type Section = z.infer<typeof sectionSchema>
export const loopSchema = z.strictObject({startBar:bar,endBar:bar})
export const musicSchema = z.strictObject({
  format:z.literal('starweave/music@1'), title:z.string().min(1).max(60),
  seed:z.int().min(0).max(0xffffffff),
  bpm:z.number().min(48).max(180), beatsPerBar:z.union([z.literal(3),z.literal(4)]),
  room:unit, master:unit, response:unit, humanize:unit,
  eventMix:z.partialRecord(z.enum(phases),z.partialRecord(z.enum(parts),level)).optional(),
  loop:loopSchema, layers:z.record(z.enum(parts),layer),
  sections:z.array(sectionSchema).min(1).max(12)
}).superRefine((r,c)=>{
  if(new Set(r.sections.map(s=>s.id)).size!==r.sections.length)c.addIssue({code:'custom',message:'段落编号重复'})
  const bars = r.sections.reduce((n,s)=>n+s.bars,0)
  if(bars>128 || r.loop.startBar>=r.loop.endBar || r.loop.endBar>bars)
    c.addIssue({code:'custom',message:'循环区间超出曲谱'})
  for(const s of r.sections) for(const p of parts){
    if(s.notes[p].some(n=>n[0]>=s.bars*r.beatsPerBar))
      c.addIssue({code:'custom',message:s.name+'有音符起点超出段落'})
  }
})
export type MusicRecipe = z.infer<typeof musicSchema>
export interface MusicEvent { kind:string; time:number; duration:number; seed:number }
export interface Stereo { left:Float32Array; right:Float32Array }
export const beatSeconds = (r:MusicRecipe) => 60/r.bpm
export const barSeconds = (r:MusicRecipe) => r.beatsPerBar*beatSeconds(r)
export const musicDuration = (r:MusicRecipe) => r.loop.endBar*barSeconds(r)
