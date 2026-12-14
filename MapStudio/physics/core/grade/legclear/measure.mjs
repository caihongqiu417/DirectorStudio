import {dist,sub,dot,flat,len,unit,clamp} from '../../../actors/math.mjs'

const sides=['Left','Right']
const degrees=(a,b)=>Math.acos(clamp(dot(unit(a),unit(b)),-1,1))*180/Math.PI
function pose(j,side){
  const [h,k,a,t]=['Thigh','Shin','Foot','Toes'].map(key=>j[side+key])
  return {thigh:sub(k,h),calf:sub(a,k),foot:sub(t,a),flex:degrees(sub(k,h),sub(a,k)),
    ankle:degrees(sub(k,a),sub(t,a))}
}

export function compare(original,raw){
  const a=original.frames,b=raw.frames
  if(a.length!==b.length||original.fps!==raw.fps)throw Error('工程帧数或帧率不一致')
  const peaks={}
  const peak=(k,v,t)=>{
    if(!peaks[k]||v>peaks[k].value)peaks[k]={tick:t,value:v}
  }
  let first=null,last=null
  for(const [i,f] of b.entries()){
    const j=f.joints,old=a[i].joints
    if(JSON.stringify(j)!==JSON.stringify(old)){
      first??=i
      last=i
    }
    for(const key of ['Pelvis','LeftFoot','RightFoot','LeftShin','RightShin']){
      const move=sub(j[key],old[key])
      peak(key+'YMM',1000*Math.abs(move[1]),i)
      peak(key+'XZMM',1000*len(flat(move)),i)
      if(i){
        const prev=sub(b[i-1].joints[key],a[i-1].joints[key])
        peak(key+'CorrectionStepMM',1000*dist(move,prev),i)
      }
    }
    for(const side of sides){
      const before=pose(old,side),after=pose(j,side)
      for(const k of ['thigh','calf','foot']){
        peak('lengthMM',1000*Math.abs(len(before[k])-len(after[k])),i)
        peak(k+'TurnDeg',degrees(before[k],after[k]),i)
      }
      for(const k of ['flex','ankle']){
        peak(k+'ChangeDeg',Math.abs(after[k]-before[k]),i)
        if(i){
          const da=before[k]-pose(a[i-1].joints,side)[k]
          const db=after[k]-pose(b[i-1].joints,side)[k]
          peak(k+'ExtraStepDeg',Math.abs(da-db),i)
        }
      }
      if(f.legs[side].support){
        for(const k of ['Foot','Toes'])peak('supportMM',1000*dist(j[side+k],old[side+k]),i)
      }
    }
    peak('boxXZMM',1000*len(flat(sub(f.box.position,a[i].box.position))),i)
  }
  const lastDiff=sub(b.at(-1).box.position,a.at(-1).box.position)
  return {first,last,peaks,boxEndMM:1000*len(flat(lastDiff)),boxDeltaMM:lastDiff.map(x=>x*1000)}
}
