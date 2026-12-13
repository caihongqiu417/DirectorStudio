import {designMusic,renderMusic} from '../contrib/music/index.js'
import {designSfx,renderSfx} from '../contrib/soundfx/index.js'
import {eventsFromSequence,designMix,mixTimeline} from '../contrib/mixlab/index.js'
import type {Project} from '../sdk/document.js'
import type {Sequence} from '../sdk/kit.js'
import {audibleContact,strikeCue,strikePcm,swing,voiceKey} from './impactSound.js'

export type Soundtrack=NonNullable<Project['soundtrack']>
export const exampleTrack:Soundtrack={music:'用古筝和笛子，留点空，别盖住动作',sfx:'起势有风声，出手像丝绸划过，命中时像冰裂',mix:'命中时音乐让开一点',musicOn:true,sfxOn:true}
export function compose(track:Soundtrack,sequence:Sequence,duration:number,rate=24000){
  if(!Number.isFinite(duration)||duration<=0||duration>300)throw Error('单次编曲最长五分钟，请拆成几段')
  // 每次施放保留自己的力度与局部时刻。音乐的节拍锚点仍是实际出手、接触时刻。
  const beats=sequence.casts.flatMap(cast=>{
    const contacts=cast.contacts.filter(c=>audibleContact(c)||!c.secondary&&(c.target<0||c.immune))
    return eventsFromSequence([{...cast,contacts}]).map(e=>({...e,skill:cast.skill}))
  }).sort((a,b)=>a.time-b.time)
  const music=track.musicOn?renderMusic(designMusic(track.music),beats,duration,rate):undefined
  const events=beats.filter(e=>!(swing(e.skill)&&e.kind==='miss')&&!(e.skill.melee&&e.kind==='charge'&&!e.skill.charge))
    .map(e=>{
      const cue=e.kind==='release'||e.kind==='charge'||e.kind==='contact'?
        strikeCue(e.skill,e.kind,e.time,e.shot):undefined
      return {...e,cue,time:cue?.time??e.time}
    }).sort((a,b)=>a.time-b.time)
  const recipe=track.sfx.trim()?designSfx(track.sfx):undefined
  const mix=designMix(track.mix)
  const clips=new Map<string,Float32Array>()
  // Repeated layers can reuse their timbre without storing a full audio stream in the project.
  return mixTimeline({duration,sampleRate:rate,events,music,mix:{...mix,fadeMs:18},sfx:e=>{
    if(!track.sfxOn||e.time>=duration)return
    const seconds=Math.min(120,e.duration,duration-e.time+.1)
    const key=e.cue?voiceKey(e.skill,e.cue,recipe):
      [e.kind,seconds,e.seed%5,e.sound,recipe?.windows.some(w=>!w.relative)?e.time:''].join('|')
    if(!clips.has(key)){
      const clip=e.cue?strikePcm(e.skill,e.cue,rate,recipe):
        renderSfx(recipe??designSfx(e.sound),{...e,duration:seconds},rate)
      if(clips.size>=32)clips.delete(clips.keys().next().value!)
      clips.set(key,clip)
    }
    return clips.get(key)
  }})
}
const cache=new WeakMap<Sequence,{track:Soundtrack,duration:number,pcm:AudioBuffer}>()
export function renderTrack(ctx:BaseAudioContext,track:Soundtrack,sequence:Sequence,duration:number){
  const prev=cache.get(sequence)
  if(prev&&prev.track===track&&prev.duration===duration)return prev.pcm
  const rate=24000,{left,right}=compose(track,sequence,duration,rate)
  const pcm=ctx.createBuffer(2,left.length,rate)
  pcm.getChannelData(0).set(left);pcm.getChannelData(1).set(right)
  cache.set(sequence,{track,duration,pcm})
  return pcm
}
