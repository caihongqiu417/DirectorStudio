import {add,mul,sub,flat,len,unit,mix} from '../../../actors/math.mjs'
import {segmentGap} from '../recheck/fit/gap.mjs'

const clip=(v,r)=>len(v)>r?mul(unit(v),r):v
const zero=[0,0,0]
export function respond(raw,plan,{footGain=1,kneeGain=1,normalGain=0,limitMM=24,neighbour=.18,radius=0}={},previous=[]){
  const {side}=plan
  if(![footGain,kneeGain,normalGain,limitMM,neighbour,radius].every(x=>Number.isFinite(x)&&x>=0)||
    normalGain>0&&radius<=0)throw Error('反馈增益、限幅或实际小腿半径无效')
  const drives=raw.frames.map(f=>{
    const p=f.legs[side]
    const {knee,ankle,actualKnee,actualAnkle}=p
    const miss=radius?Math.max(0,-segmentGap(knee,ankle,radius,radius,f.box)):0
    if(!p.touch&&p.impulse<=0&&!miss)return {foot:zero,knee:zero}
    const normal=unit(flat(sub(mix(knee,ankle,.5),f.box.position)),zero)
    return {foot:mul(flat(sub(actualAnkle,ankle)),footGain),
      knee:add(mul(sub(actualKnee,knee),kneeGain),mul(normal,normalGain*miss))}
  })
  return raw.frames.map((f,i)=>{
    function at(k){
      const shift=add(drives[i][k],mul(add(drives[i-1]?.[k]??zero,drives[i+1]?.[k]??zero),neighbour))
      return clip(add(previous[i]?.[k]??zero,shift),limitMM*.001)
    }
    return {knee:at('knee'),foot:f.legs[side].support?zero:at('foot')}
  })
}
