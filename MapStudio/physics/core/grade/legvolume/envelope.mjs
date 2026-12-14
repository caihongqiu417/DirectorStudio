import {add,sub,mul,unit,len,dist,flat,dot} from '../../../actors/math.mjs'
import {rotatedLegs} from '../legs.mjs'
import {articulate} from '../loadpulse/curve.mjs'

const check=(v,s)=>{if(!v)throw Error(s)}
const sides=['Left','Right']
export function episodes(take,raw,rows,thresholdMM=14,transfer=false){
  const windows=[]
  for(const w of take.metadata.grade.supports){
    for(const side of sides){
      const names=[side+'Thigh',side+'Shin']
      const samples=rows.filter(r=>r.timeFrame>w.start&&r.timeFrame<w.end)
      const depth=r=>-Math.min(...names.map(n=>r.bones[n]))
      const peak=samples.reduce((a,b)=>!a||depth(b)>depth(a)?b:a,null)
      if(!peak||depth(peak)<thresholdMM)continue
      const i=Math.round(peak.timeFrame)
      if(i<=w.start||i>=w.end)continue
      const axis=unit(flat(sub(raw.frames[i+1].legs[side].knee,raw.frames[i-1].legs[side].knee)))
      const toward=unit(flat(sub(raw.frames[i].box.position,raw.frames[i].legs[side].knee)))
      if(dot(axis,toward)<.45)continue
      let k=samples.indexOf(peak)
      while(k>0&&depth(samples[k-1])>0)k--
      const first=samples[k].timeFrame
      const hits=samples.filter(r=>r.timeFrame>=first&&r.timeFrame<=peak.timeFrame&&names.some(n=>r.impulse[n]>1e-6))
      if(!hits.length)continue
      windows.push({w,side,stance:w.side===side,depth:depth(peak),axis,first,time:peak.timeFrame})
    }
  }
  if(!transfer)return windows
  // A loaded support leg may be sharing the impact with the next swing.
  // Let that other leg approach sooner while keeping the planted foot.
  return windows.map(event=>{
    if(!event.stance)return event
    const side=sides.find(s=>s!==event.side)
    const {w,time}=event,i=Math.round(time)
    const axis=unit(flat(sub(raw.frames[i+1].legs[side].knee,raw.frames[i-1].legs[side].knee)))
    const toward=unit(flat(sub(raw.frames[i].box.position,raw.frames[i].legs[side].knee)))
    const close=rows.some(r=>r.timeFrame>w.start&&r.timeFrame<w.end&&
      Math.abs(r.timeFrame-time)<take.fps*.08&&['Thigh','Shin'].some(b=>r.bones[side+b]<0&&r.impulse[side+b]>1e-6))
    if(!close||dot(axis,toward)<.3)return null
    return {...event,stance:false,transfer:true,side,axis}
  }).filter(Boolean)
}

export function envelope(take,event,{gain=1,bias=1,spread=.075,lead=.03,lateral=0}={}){
  check([gain,bias,spread,lead,lateral].every(Number.isFinite)&&gain>0&&gain<=2&&bias>=0&&bias<=2&&
    spread>.025&&spread<=.2&&Math.abs(lead)<=.1&&Math.abs(lateral)<=1,'调整参数无效')
  const {time,axis,w,depth,side,stance}=event
  const width=take.fps*spread
  const vectors=[]
  for(let n=w.start+1;n<w.end;n++){
    const x=(n-time+lead*take.fps)/width
    if(Math.abs(x)>3.75)continue
    const t=Math.min(1,(n-w.start)/width,(w.end-n)/width)
    const scale=depth*.001*gain*t*t*(3-2*t)*Math.exp(.5*(1-x*x))
    // Canonicalise zero before the preview is saved. JSON has no signed zero.
    const shift=add(mul(axis,-x*scale*(x>0?1:bias)),mul([axis[2],0,-axis[0]],lateral*scale)).map(v=>v===0?0:v)
    if(len(shift)>.00001)vectors.push({n,shift})
  }
  return {event,side,stance,vectors,options:{gain,bias,spread,lead,lateral}}
}

export function adjust(take,plan){
  if(plan.stance)return articulate(take,plan)
  const out=structuredClone(take),s=plan.side
  const [hip,knee,foot,toe]=['Thigh','Shin','Foot','Toes'].map(n=>s+n)
  for(const {n,shift} of plan.vectors){
    const stances=take.metadata.grade.supports.filter(w=>w.start<=n&&w.end>=n)
    check(stances.length===1&&stances[0].side!==s,'摆动侧不能承重')
    const actor=out.frames[n].actors[0],j=actor.joints
    const h=j[hip],k=j[knee]
    const p=add(h,mul(unit(sub(add(k,shift),h)),dist(h,k)))
    const move=sub(p,k)
    const next={...j,[knee]:p,[foot]:add(j[foot],move),[toe]:add(j[toe],move)}
    actor.rotations=rotatedLegs(actor,next)
    actor.joints=next
  }
  return out
}
