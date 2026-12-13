import type {Stereo} from './index.js'

/** 选择不早于请求时刻、可精确换算回整数采样的起播时间。 */
export function startFrame(time:number,rate:number){
  const first=Math.ceil(time*rate)
  if(!Number.isSafeInteger(first)||first<0||!Number.isInteger(rate)||rate<=0)
    throw RangeError('起播时间或采样率无效')
  for(let step=0;step<8;step++){
    const frame=first+step
    if(frame/rate*rate===frame)return frame
  }
  return first
}

/** Web Audio 可选适配。预览与离线编码分别使用同一 PCM。 */
export function timelineBuffer(ctx:BaseAudioContext,pcm:Stereo,rate:number){
  if(pcm.left.length!==pcm.right.length||!pcm.left.length)throw Error('需要一段等长的双声道声音')
  const buffer=ctx.createBuffer(2,pcm.left.length,rate)
  buffer.getChannelData(0).set(pcm.left)
  buffer.getChannelData(1).set(pcm.right)
  return buffer
}

export function transport(ctx:AudioContext,buffer:AudioBuffer,destination:AudioNode=ctx.destination){
  let active:AudioBufferSourceNode|undefined
  let sample=0,began=0
  const sr=buffer.sampleRate
  const position=()=>Math.min(buffer.length,sample+(active?Math.max(0,Math.round((ctx.currentTime-began)*sr)):0))
  function pause(){
    sample=position()
    if(active){
      active.onended=null
      active.stop()
      active.disconnect()
      active=undefined
    }
  }
  function play(at=position()/sr,when=ctx.currentTime){
    if(!Number.isFinite(at)||!Number.isFinite(when))throw RangeError('播放时间无效')
    pause()
    sample=Math.min(buffer.length,Math.max(0,Math.round(at*sr)))
    if(sample===buffer.length)return
    const source=ctx.createBufferSource()
    source.buffer=buffer
    source.connect(destination)
    source.onended=()=>{
      source.disconnect()
      if(active===source){sample=buffer.length;active=undefined}
    }
    began=startFrame(Math.max(when,ctx.currentTime),ctx.sampleRate)/ctx.sampleRate
    active=source
    source.start(began,sample/sr)
  }
  return {pause,play,position:()=>position()/sr,playing:()=>!!active}
}
