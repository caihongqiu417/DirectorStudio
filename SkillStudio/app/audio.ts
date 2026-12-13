import type {Skill,Frame} from '../sdk/model.js'
import {renderTrack,type Soundtrack} from './soundtrack.js'
import type {Sequence} from '../sdk/kit.js'
import {audibleContact,strikeCue,strikePcm,voiceKey,type StrikeCue} from './impactSound.js'

/** 以事件时刻而非渲染帧数触发，时间轴拖动时静音。 */
export class Sound {
  ctx?:AudioContext
  bus?:GainNode
  private playing?:AudioBufferSourceNode
  private timeline?:Sequence
  private score?:Soundtrack
  private lastTime=0
  private at=0
  private rate=1
  start(){
    this.stop()
    if(!globalThis.AudioContext)return
    const a=this.ctx??=new AudioContext()
    void a.resume()
    this.bus=a.createGain();this.bus.connect(a.destination)
  }
  arranged(track:Soundtrack,sequence:Sequence,time:number,rate:number){
    const a=this.ctx,b=this.bus
    if(!a||!b)return
    const forward=time>=this.lastTime
    this.lastTime=time
    if(this.playing&&forward&&this.timeline===sequence&&this.score===track&&this.rate===rate&&Math.abs((a.currentTime-this.at)*rate-time)<.14)return
    this.playing?.stop()
    const source=a.createBufferSource()
    source.buffer=renderTrack(a,track,sequence,sequence.span)
    source.playbackRate.value=rate
    source.connect(b)
    this.at=a.currentTime-time/rate
    this.playing=source;this.rate=rate;this.timeline=sequence;this.score=track
    source.start(0,Math.max(0,time))
  }
  stop(){this.playing?.stop();this.playing=undefined;this.timeline=undefined;this.score=undefined;this.bus?.disconnect();this.bus=undefined}
  cue(s:Skill,frame:Frame,from:number,to:number){
    const a=this.ctx,b=this.bus
    // 预览在一次刷新后才拿到整段事件，以窗口起点对齐音频时钟，保留窗内间隔。
    if(a&&b&&to>from)playCues(a,b,s,frame,from,to,a.currentTime+(to-from))
  }
  dispose(){this.stop();void this.ctx?.close()}
}

const buffers=new WeakMap<BaseAudioContext,Map<string,AudioBuffer>>()
function sourceFor(a:BaseAudioContext,s:Skill,cue:StrikeCue){
  let cache=buffers.get(a)
  if(!cache)buffers.set(a,cache=new Map())
  const key=voiceKey(s,cue)
  const saved=cache.get(key)
  if(saved)return saved
  const data=strikePcm(s,cue,a.sampleRate)
  const buffer=a.createBuffer(1,data.length,a.sampleRate)
  buffer.getChannelData(0).set(data)
  if(cache.size>=48)cache.delete(cache.keys().next().value!)
  cache.set(key,buffer)
  return buffer
}

/** 窗口取左开右闭。每次主接触只有一个音源，单次刷新跨过多次命中也保留原间距。 */
export function playCues(a:BaseAudioContext,b:AudioNode,s:Skill,frame:Frame,from:number,to:number,start:number){
  if(s.sound==='off'||!s.volume||to<=from)return
  const concurrency=s.interval===0?s.count:Math.sqrt(1+Math.min(s.count-1,.16/s.interval))
  const active:{source:AudioBufferSourceNode;time:number}[]=[]
  function schedule(cue:StrikeCue){
    if(cue.time>to||cue.time<=from&&!(cue.time===0&&from===0))return
    const source=a.createBufferSource(),gain=a.createGain()
    source.buffer=sourceFor(a,s,cue)
    gain.gain.value=s.volume/(cue.kind==='charge'?1:concurrency)
    source.connect(gain);gain.connect(b)
    active.push({source,time:cue.time})
  }
  if(!s.melee||s.charge)schedule(strikeCue(s,'charge',0))
  for(let shot=0;shot<s.count;shot++)
    schedule(strikeCue(s,'release',s.release+shot*s.interval,shot))
  for(const c of frame.contacts)
    if(audibleContact(c))schedule(strikeCue(s,'contact',c.time,c.shot))
  // 冷缓存合成可能跨过多个音频块。全部就绪后只读取一次设备时钟，避免挤掉第二声的间距。
  const base=Math.max(start-to,a.currentTime-from)
  for(const {source,time} of active)source.start(base+time)
}
