import { z } from 'zod'
import { compileScore, fromProject, type Bind } from '../score/index.js'
import type { Project } from '../../sdk/document.js'
import type { Runtime } from '../../sdk/runtime.js'

/** 试听侧车。时间仍来自工程，能独立选择发音形态。 */
export const voiceSchema = z.strictObject({
  registerHz: z.number().min(75).max(1000),
  attackMs: z.number().min(2).max(100),
  tailMs: z.number().min(100).max(650),
  instrument: z.enum(['mallet', 'pluck']),
  gapMs: z.number().min(0).max(220),
  duckDb: z.number().min(-24).max(0),
  variationCents: z.number().min(0).max(48),
  bedLevel: z.number().min(0).max(0.15)
})
export type Voice = z.infer<typeof voiceSchema>
export const rate = 48000
export interface Cue { at:number; shot:number; target:number; level:number; group:string }
export interface Take {
  fps:number; span:number; releases:Cue[]; hits:Cue[]
}

/** Score 的出手以作品帧为准，确认音取 SDK 第一次有效主接触的作品帧。 */
export function auditionTake(p:Project, engine:Runtime, bind?:Bind):Take {
  const {score,options,sequence} = fromProject(p, engine, {bind})
  const table = compileScore(score, options)
  if (!table.ok) throw Error(table.diagnostics.map(d => d.message).join('\n'))
  const releases:Cue[] = []
  for (const e of table.events) {
    if (e.channel !== 'audio' || Number(e.params?.volume) <= 0) continue
    releases.push({at:e.frame / table.fps, shot:Number(e.params?.shot), target:e.target,
      level:Number(e.params?.volume), group:String(e.params?.cast)})
  }
  const hits:Cue[] = []
  for (const cast of sequence?.casts ?? []) {
    if (cast.behavior || cast.skill.sound === 'off' || !cast.skill.volume) continue
    const seen = new Set<number>()
    for (const e of [...cast.contacts].sort((a,b) => a.time-b.time)) {
      if (e.target < 0 || e.immune || e.secondary || seen.has(e.shot)) continue
      seen.add(e.shot)
      const frame = Math.ceil((cast.start+e.time)*p.fps - 1e-8)
      hits.push({at:frame/p.fps, shot:e.shot, target:e.target, level:cast.skill.volume,
        group:String(cast.index)})
    }
  }
  return {fps:p.fps, span:Math.max(1,sequence?.span ?? 0,...releases.map(e=>e.at+.7),...hits.map(e=>e.at+.4)),
    releases, hits:hits.sort((a,b)=>a.at-b.at)}
}

export function rms(x:Float32Array, start=0, end=x.length) {
  let sum=0
  const stop=Math.min(x.length,end)
  for (let i=start;i<stop;i++) sum += x[i]*x[i]
  return Math.sqrt(sum/Math.max(1,stop-start))
}

function note(hz:number, seconds:number, attack:number, plucked=false) {
  const out = new Float32Array(Math.ceil(seconds*rate))
  // 拨弦由短噪声激励和弦长延迟近似，敲击声由三个分别衰减的模态组成。
  const string = new Float32Array(Math.max(2, Math.round(rate/hz-.5)))
  let seed=421, slot=0
  for (let i=0;i<string.length;i++) {
    seed=seed*16807%2147483647
    string[i]=seed/1073741823.5-1
  }
  for (let i=0;i<out.length;i++) {
    const t=i/rate, phase=2*Math.PI*hz*t
    const envelope=Math.min(1,t/attack)*Math.exp(-4*t/seconds)*Math.min(1,(seconds-t)/.012)
    if (plucked) {
      const next=(slot+1)%string.length
      out[i]=string[slot]*envelope
      string[slot]=.497*(string[slot]+string[next])
      slot=next
    } else {
      const strike=Math.sin(phase)+.42*Math.exp(-8*t)*Math.sin(phase*2.71)+.16*Math.exp(-16*t)*Math.sin(phase*4.13)
      out[i]=strike*envelope
    }
  }
  // 等长单音的平均能量对齐，响亮程度不会替换音色成为简单线索。
  const gain=.16/Math.max(.001,rms(out))
  for (let i=0;i<out.length;i++) out[i]*=gain
  return out
}
function add(dest:Float32Array, at:number, wave:Float32Array, gain:number) {
  const offset=Math.round(at*rate)
  for (let i=0;i<wave.length && i+offset<dest.length;i++) dest[offset+i]+=gain*wave[i]
}

export function render(take:Take, input:Voice) {
  const v=voiceSchema.parse(input)
  if (!Number.isFinite(take.span) || take.span<=0 || take.span>60) throw Error('听辨短段的时长需在 0 至 60 秒内')
  const buffer=()=>new Float32Array(Math.ceil(take.span*rate))
  const cast=buffer(), contact=buffer(), bed=buffer()
  for (const e of take.releases) {
    const deviation=[0,1,-.8,.55,-1,.75][e.shot % 6]*v.variationCents
    add(cast,e.at,note(v.registerHz*2**(deviation/1200),v.tailMs/1000,v.attackMs/1000,v.instrument==='pluck'),e.level*.64)
  }
  for (const e of take.hits) {
    add(contact,e.at,note(192,.28,.003),e.level*.85)
    add(contact,e.at,note(720,.09,.002),e.level*.43)
  }
  if (take.releases.length) {
    const last=Math.max(...take.releases.map(e=>e.at),...take.hits.map(e=>e.at))
    for (let beat=0;beat*.25<=last+.15;beat++)
      add(bed,beat*.25,note([147,220,196,165][beat%4],.48,.024),v.bedLevel)
  }
  const gain=new Float32Array(bed.length).fill(1)
  const space=new Float32Array(bed.length).fill(1)
  function recess(curve:Float32Array,begin:number,end:number,level:number,ramp:number) {
    const lo=Math.max(0,Math.floor((begin-ramp)*rate)), hi=Math.min(gain.length,Math.ceil((end+ramp)*rate))
    for (let i=lo;i<hi;i++) {
      const strength=Math.max(0,Math.min(1,1+(i/rate-begin)/ramp,1+(end-i/rate)/ramp))
      curve[i]=Math.min(curve[i],1-(1-level)*strength)
    }
  }
  const first=take.releases[0]?.at
  if (first!==undefined && v.gapMs>0) recess(space,first-v.gapMs/1000,first,0,.01)
  if (v.duckDb<0) for (const e of take.hits) recess(gain,e.at,e.at+.12,10**(v.duckDb/20),.025)
  const mix=buffer()
  let peak=0
  for (let i=0;i<mix.length;i++) {
    bed[i]*=gain[i]*space[i]
    cast[i]*=gain[i]
    mix[i]=cast[i]+contact[i]+bed[i]
    peak=Math.max(peak,Math.abs(mix[i]))
  }
  return {mix,cast,contact,bed,peak}
}

export function pcmWav(x:Float32Array) {
  const b=Buffer.alloc(44+2*x.length)
  b.write('RIFF'); b.writeUInt32LE(b.length-8,4); b.write('WAVEfmt ',8)
  b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(1,22)
  b.writeUInt32LE(rate,24); b.writeUInt32LE(rate*2,28); b.writeUInt16LE(2,32)
  b.writeUInt16LE(16,34); b.write('data',36); b.writeUInt32LE(2*x.length,40)
  for (let i=0;i<x.length;i++) {
    if (!Number.isFinite(x[i]) || Math.abs(x[i])>1) throw Error('声音超出 PCM 范围，请降低工程音量或伴奏电平')
    b.writeInt16LE(Math.round(32767*x[i]),44+2*i)
  }
  return b
}
