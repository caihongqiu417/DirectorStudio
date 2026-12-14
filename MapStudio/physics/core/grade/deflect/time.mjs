import {remap} from '../sustain/phase.mjs'

// Move the deceleration envelope earlier with respect to the underlying
// stride while preserving the source's first and last sample times.
export function advance(source,id,frames){
  if(!frames)return source
  const phase=source.metadata.sustain?.phase
  if(!phase||phase.length!==source.frames.length||!Number.isFinite(frames)||frames<0||frames>source.fps*.25)
    throw Error('需要有效的受阻时钟和提前量')
  const n=phase.length-1
  const at=u=>u>=n?phase[n]+u-n:phase[Math.floor(u)]*(1-u%1)+phase[Math.ceil(u)]*(u%1)
  const inverse=t=>{
    if(t<=0)return 0
    if(t>=phase[n])return n
    const k=phase.findIndex(x=>x>=t)
    return k-1+(t-phase[k-1])/(phase[k]-phase[k-1])
  }
  const shifted=phase.map((_,i)=>i===0?0:i===n?phase[n]:at(i+frames)-frames)
  const map=shifted.map(inverse)
  const result=remap(source,id,map)
  result.metadata.sustain={id,phase:shifted,sourceTimes:map}
  return result
}
