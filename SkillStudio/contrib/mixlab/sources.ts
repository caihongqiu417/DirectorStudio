/** 验收用的源桥接。独立混音器不导入配乐或合成器。 */
import {designMusic,renderMusic} from '../music/index.js'
import {designSfx,renderSfx} from '../soundfx/index.js'
import {designMix,eventsFromSequence,type MixSettings} from './index.js'
import {audition} from './example.js'
import type {Runtime} from '../../sdk/runtime.js'
import type {Project} from '../../sdk/document.js'

export const command='命中提高 2 dB，飞行小一点，命中时音乐让位 8 dB'
export const baseline:MixSettings=designMix('音乐设为 -6 dB，关闭音乐让位',{fadeMs:10})
export const candidate=designMix(command,baseline)

export function prepare(p:Project,runtime:Runtime,style='轻盈流动',accent='命中改用水晶'){
  const sequence=audition(p,runtime)
  const events=eventsFromSequence(sequence)
  const sampleRate=48000,duration=sequence.span
  const voices=p.skills.map(s=>designSfx(s.sound+'，'+style+'，'+accent))
  const sfx=events.map(e=>renderSfx(voices[p.skills.findIndex(s=>s.id===e.skillId)],e,sampleRate))
  const score=designMusic(style)
  const music=renderMusic(score,events,duration,sampleRate)
  const options={events,sfx,music,sampleRate,duration,mix:candidate}
  return {options,voices,score,sequence}
}
