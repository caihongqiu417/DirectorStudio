import { actorAt, createSkill, emptyProject, modify, pt, Session, type Project } from '../../sdk/document.js'
import type { Runtime } from '../../sdk/runtime.js'
import type { Take, ExpectedTake } from './index.js'

export const duration = 3
export interface Score { format: 'avcheck/fixture-score@1'; gain: number; notes: number[] }
export interface EditState { project: Project; score: Score }
export function newScene(): EditState {
  const editor = new Session(emptyProject())
  const first = { ...createSkill('回声', 'echo'), count: 1, path:'line' as const, pattern:'field' as const, target:'self' as const,
    area: 2, release: 0.625, recovery: 0.75, effect:'none' as const, sound:'glass' as const }
  editor.propose({...editor.accepted, actors:[actorAt(19,'astral',0,-1,0), actorAt(42,'ranger',1,0.4,0)],
    aim:pt(1,0), skills:[first, createSkill('下一段','next')],
    locks:[{id:'next',part:'stage'}]})
  editor.accept()
  editor.propose(modify(editor.accepted,'echo',{volume:0.55, camera:'push'}))
  editor.accept()
  return {project:editor.accepted,score:{format:'avcheck/fixture-score@1', gain:0.065, notes:[180,225,270,360]}}
}

export function checkScore(score: Score) {
  if (score.format !== 'avcheck/fixture-score@1' || !Number.isFinite(score.gain) || score.gain < 0 || score.gain > 0.5 ||
    !Array.isArray(score.notes) || !score.notes.length || score.notes.some(n => !Number.isFinite(n) || n < 30 || n > 2000))
    throw Error('invalid fixture score')
  return score
}

// A synthetic post-contact audio cue and a separately sampled activity mask.
// Only the first skill is played. The sibling skill and lock exercise edit isolation.
export function renderFixture(runtime: Runtime, state: EditState, rate = 24000) {
  const { project: p, score } = state
  checkScore(score)
  const s = p.skills[0], caster = p.actors[0]
  const origin = {...caster.pos,y:caster.height*0.6}
  const sample = (at:number) => runtime.sample(s,p.actors,at,origin,p.aim)
  // Audio uses the continuous contact timestamps. Visuals evaluate the kernel at each work frame.
  const contacts = [...new Set(sample(duration).contacts.filter(c => c.target > 0).map(c => c.time))].sort((a,b)=>a-b)
  const frames = Math.ceil(duration*p.fps)
  const visual = new Float32Array(frames)
  const frameMs: number[] = []
  for (let f = 0; f < frames; f++) {
    const begin = performance.now()
    const t = f/p.fps, frame = sample(t)
    if (s.impact && frame.contacts.some(c => c.target > 0 && c.time <= t+1e-9 && t-c.time < 0.135)) visual[f] = 1
    frameMs.push(performance.now()-begin)
  }
  const n = Math.round(duration * rate), backing = new Float32Array(n), foreground = new Float32Array(n), mix = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i/rate
    const beat = (i%rate)/rate
    const note = Math.floor(beat*score.notes.length), age = beat - note/score.notes.length
    const edge = Math.min(1, t*60, (n-1-i)/rate*60)
    const noteEnv = Math.min(1, age*160, (1/score.notes.length-age)*160) * Math.exp(-age*6)
    backing[i] = score.gain*edge*noteEnv*(0.8*Math.sin(2*Math.PI*score.notes[note]*age) + 0.2*Math.sin(4*Math.PI*score.notes[note]*age))
  }
  if (s.sound !== 'off') for (const onset of contacts) {
    const start = Math.round(onset*rate), length = Math.min(n-start, Math.round(rate*0.21))
    const pitch = { glass:940, wind:520, pulse:280 }[s.sound]
    for (let i = 0; i < length; i++) {
      const t = i/rate, envelope = Math.min(1,t*420,(length-i-1)/rate*100)*Math.exp(-t*16)
      const phase = 2*Math.PI*(pitch*t + 40*(1-Math.exp(-t*10))/10)
      foreground[start+i] += s.volume*0.6*envelope*(Math.sin(phase)+0.2*Math.sin(phase*1.8))
    }
  }
  for (let i=0;i<n;i++) mix[i] = foreground[i]+backing[i]
  const take: Take = {rate,fps:p.fps,foreground,backing,mix,visual}
  const expected: ExpectedTake = {fps:p.fps,seconds:duration,audioCues:s.sound !== 'off' && s.volume > 0 ? contacts : [],
    visualCues:s.impact ? contacts : [], loop:{start:0.25,end:1.25}}
  return { take, expected, contacts, frameMs }
}

export function wave(pcm: Float32Array, rate: number) {
  const file = Buffer.alloc(44 + pcm.length*2)
  file.write('RIFF'); file.writeUInt32LE(file.length-8,4); file.write('WAVEfmt ',8)
  file.writeUInt32LE(16,16); file.writeUInt16LE(1,20); file.writeUInt16LE(1,22)
  file.writeUInt32LE(rate,24); file.writeUInt32LE(rate*2,28); file.writeUInt16LE(2,32); file.writeUInt16LE(16,34)
  file.write('data',36); file.writeUInt32LE(pcm.length*2,40)
  for (let i=0;i<pcm.length;i++) file.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(pcm[i]*32768))),44+2*i)
  return file
}
