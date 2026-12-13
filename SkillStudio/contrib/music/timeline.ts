import {barSeconds,beatSeconds,musicDuration,type MusicRecipe,type MusicEvent} from './types.js'
import {auditionStems} from './interactive.js'

export interface Request {r:MusicRecipe,e:MusicEvent[],rate:number,musicDb:number,fxKind?:string}

/** 试听缓冲区含稳定的重复段。导出仍截取第一遍，前奏事件只放一次。 */
export function previewBuffers({r,e,rate,musicDb,fxKind}:Request){
  const d=musicDuration(r),start=barSeconds(r)*r.loop.startBar,cycle=d-start
  const timeline=e.filter(x=>x.time<d)
  const repeat=timeline.filter(x=>x.time>=start)
  const tail=Math.max(3,beatSeconds(r)*2.92+.65)
  const overflow=timeline.reduce((m,x)=>Math.max(m,x.time+Math.max(tail,x.duration+.3)-d),0)
  const early=repeat.some(x=>x.time<start+.12)
  const extend=start>0||overflow>0||early
  const copies=extend?Math.max(1,Math.ceil(Math.max(start>0?4:0,overflow)/cycle)):0
  const length=d+copies*cycle
  const ahead=early?.12:0
  const n=Math.round(length*rate)
  if(n>12_000_000||timeline.length+copies*repeat.length>2048)
    throw RangeError('双轨试听内存不足，请缩短乐段或减少循环里的事件。')
  for(let i=1;i<=copies+1;i++)for(const x of repeat){
    const time=x.time+i*cycle
    if(time<length+ahead-1e-8)timeline.push({...x,time})
  }
  if(timeline.reduce((s,x)=>s+Math.ceil((x.duration||3)*rate),0)>24_000_000)
    throw RangeError('音效总时长超出试听容量，请分段试听。')
  const pcm=auditionStems(r,timeline,length+ahead,rate,{musicDb,fxKind})
  if(ahead)for(const stereo of [pcm,pcm.sfx,pcm.music]){
    stereo.left=stereo.left.subarray(0,n)
    stereo.right=stereo.right.subarray(0,n)
  }
  return pcm
}
