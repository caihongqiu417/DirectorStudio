import {Quaternion,Vector3} from 'three'

const validPoint=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)
const check=(value,text)=>{if(!value)throw Error(text)}
export const horizontal=(a,b)=>Math.hypot(a[0]-b[0],a[2]-b[2])
export const distance=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k]))
export const max=values=>values.reduce((m,x)=>Math.max(m,x),-Infinity)
export const range=values=>[-max(values.map(x=>-x)),max(values)]

// Signed separation in metres. The box frame is its world collider frame,
// not the pivot of the scene node (often at the bottom of the crate).
export function sphereBoxGap(point,radius,{position,rotation,size}){
  check([point,position,size].every(validPoint)&&size.every(x=>x>0)&&Number.isFinite(radius)&&radius>0,
    '需要世界坐标、球半径和完整的盒尺寸')
  check(rotation?.length===4&&rotation.every(Number.isFinite)&&Math.abs(Math.hypot(...rotation)-1)<1e-5,
    '需要单位四元数')
  const local=new Vector3(...point).sub(new Vector3(...position))
    .applyQuaternion(new Quaternion(...rotation).normalize().invert()).toArray()
  const q=local.map((x,i)=>Math.abs(x)-size[i]/2)
  return Math.hypot(...q.map(x=>Math.max(0,x)))+Math.min(0,Math.max(...q))-radius
}

export function supportStats(rows,windows){
  check(windows?.length,'需要已确认的支撑时段')
  return windows.map(({side,start,end})=>{
    check(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<=end&&end<rows.length,
      '支撑区间越界')
    const get=t=>rows[t]?.feet[side]
    const frames=rows.slice(start,end+1).map(row=>row.feet[side])
    check(frames.every(Boolean),'找不到对应脚')
    const stats=key=>{
      const all=frames.map(f=>f[key])
      return {gapMM:range(all.map(a=>a.gapMM)),driftMM:max(all.map(a=>horizontal(a.point,all[0].point)))*1000,
        edgeGapMM:[start-1,start,end,end+1].map(t=>get(t)?.[key].gapMM??null)}
    }
    return {side,start,end,heel:stats('heel'),toe:stats('toe'),proxy:stats('proxy'),
      maxFollowMM:max(frames.map(f=>f.followMM))}
  })
}

// Candidates come from complete independent solves. Editing a path may change
// the timing and strength of a contact, even if both versions hit the prop.
export function suggestRoute(reference,candidates,{minRetention=.7}={}){
  check(Number.isFinite(minRetention)&&minRetention>0&&minRetention<=1,'保留比例应大于 0 且不超过 1')
  const assess=(s)=>{
    const reasons=[]
    for(const key of ['gate','cloth','box','actorWet','boxWet']){
      const n=reference.counts[key],m=s.counts[key]
      check([m,n].every(x=>Number.isSafeInteger(x)&&x>=0),'缺少接触记录')
      if(!n?m>0:m<n*minRetention)reasons.push(key)
    }
    for(const row of [s,reference])check(row.translationMM?.length===2&&row.translationMM.every(Number.isFinite)&&
      Math.abs(Math.hypot(...row.translationMM)-row.displacementMM)<1e-6,'缺少水平位移向量')
    const along=s.translationMM.reduce((sum,v,k)=>sum+v*reference.translationMM[k],0)
    if(reference.counts.box&&along<reference.displacementMM**2*minRetention)reasons.push('displacement')
    const a=reference.atReferenceWorst,b=s.atReferenceWorst
    check(Number.isSafeInteger(a?.tick)&&a.tick===b?.tick&&a.side&&a.side===b.side,'还要检查同帧、同一只脚')
    for(const key of ['heel','toe']){
      check([a[key]?.boxMM,b[key]?.boxMM].every(Number.isFinite),'缺少同帧脚掌到箱子的距离')
      if(b[key].boxMM<Math.min(a[key].boxMM,0))reasons.push('sameFrame/'+key)
    }
    if(s.limited)reasons.push('solver')
    for(const key of ['heelIntrusionMM','toeIntrusionMM','followMM','stanceDriftMM','stanceGapMM','displacementMM']){
      check([reference[key],s[key]].every(x=>Number.isFinite(x)&&x>=0),'测量缺项')
      if(key!=='displacementMM'&&s[key]>reference[key]+(key.startsWith('stance')?1:0))reasons.push(key)
    }
    if(s.heelIntrusionMM+s.toeIntrusionMM>=reference.heelIntrusionMM+reference.toeIntrusionMM)reasons.push('noGain')
    return {name:s.name,reasons,worstMM:Math.max(s.heelIntrusionMM,s.toeIntrusionMM,s.followMM)}
  }
  const reviewed=candidates.map(assess)
  const best=reviewed.filter(c=>!c.reasons.length).sort((a,b)=>a.worstMM-b.worstMM)[0]
  return {suggestion:best?.name??null,reviewed,minRetention}
}
