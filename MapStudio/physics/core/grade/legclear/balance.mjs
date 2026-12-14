import {add,sub,mul,unit,dot,len,flat,dist} from '../../../actors/math.mjs'
import {rotatedLegs} from '../legs.mjs'

const sides=['Left','Right']
const zero=[0,0,0]
const lift=(p,dy)=>add(p,[0,dy,0])
const check=(ok,why)=>{if(!ok)throw Error(why)}

// Use the actual displaced knee, not a scripted box position. A
// one-sided pressure envelope can anticipate a peak, then release it
// over several more frames to avoid a second hit during the same step.
export function pressure(take,raw,{gain=1,capMM=45,minMM=4,lead=.125,tail=.25,side,hold=.16,
  progress=0,shortGain=0}={}){
  check([gain,capMM,minMM,lead,tail].every(Number.isFinite)&&gain>0&&gain<=4&&capMM>0&&capMM<=70&&
    minMM>=0&&lead>0&&tail>0&&Number.isFinite(hold)&&hold>=0&&progress>=0&&progress<=1&&
    shortGain>=0&&shortGain<=1&&(!side||sides.includes(side)),'反馈幅度或时间参数无效')
  const shifts=take.frames.map(()=>({}))
  const rows=[]
  for(const w of take.metadata.grade.supports){
    if(side&&w.side!==side)continue
    const impulses=[]
    for(let i=w.start;i<=w.end;i++){
      const leg=raw.frames[i].legs[w.side]
      if(!leg.support||leg.impulse<=1.e-6)continue
      const delta=sub(leg.actualKnee,leg.knee)
      if(len(delta)*1000<minMM)continue
      const point=mul(unit(delta),Math.min(capMM*.001,len(delta)*gain))
      impulses.push({i,point})
    }
    if(!impulses.length)continue
    const brief=impulses.length<take.fps*hold
    if(brief&&!shortGain)continue
    if(brief)for(const hit of impulses)hit.point=mul(hit.point,shortGain/gain)
    rows.push({support:w,impulses})
    for(let i=w.start;i<=w.end;i++){
      let target=zero,amplitude=0
      for(const hit of impulses){
        const distance=Math.abs(hit.i-i)/(take.fps*(i<hit.i?lead:tail))
        const weight=.5+.5*Math.cos(Math.PI*Math.min(1,distance))
        const size=len(hit.point)*weight
        if(size>amplitude)amplitude=size
        target=add(target,mul(hit.point,weight))
      }
      if(amplitude>0){
        const ramp=Math.min(1,(i-w.start+1)/(lead*take.fps),
          w.end===take.frames.length-1?1:(w.end+1-i)/(lead*take.fps))
        const correction=mul(unit(target),amplitude*ramp)
        if(!brief&&progress&&impulses.at(-1).i===w.end&&w.end===take.frames.length-1){
          const n=impulses.at(-1).i-impulses[0].i+1
          const weight=Math.max(0,1-(w.end-i)/n)
          const spread=mul(impulses.at(-1).point,weight)
          shifts[i][w.side]=add(mul(correction,1-progress),mul(spread,progress))
        }else shifts[i][w.side]=correction
      }
    }
  }
  return {shifts,rows}
}

export function balance(take,id,shifts){
  const out=structuredClone(take)
  for(const [i,row] of shifts.entries()){
    const keys=Object.keys(row)
    if(!keys.length)continue
    const s=keys[0]
    check(keys.length===1&&sides.includes(s),'同一时刻只调整一条支撑腿')
    const actor=out.frames[i].actors.find(a=>a.id===id),j=actor.joints
    const [hip,knee,ankle,toe]=['Thigh','Shin','Foot','Toes'].map(k=>s+k)
    const h=j[hip],k=j[knee],f=j[ankle]
    const target=add(k,row[s])
    const p=add(f,mul(unit(sub(target,f)),dist(k,f)))
    const rise=dist(h,k)**2-len(flat(sub(p,h)))**2
    check(rise>0,'大腿无法够到目标膝点')
    const dy=p[1]+Math.sqrt(rise)-h[1]
    check(dy>=-1.e-6&&dy<.035,'支撑期要求下沉或升高超过上限')
    check(!take.metadata.grade.supports.some(w=>w.side!==s&&i>=w.start&&i<=w.end),
      '另一脚正在承重，不能抬起')
    const next=Object.fromEntries(Object.entries(j).map(([key,pos])=>[key,lift(pos,dy)]))
    next[knee]=p
    next[ankle]=f
    next[toe]=j[toe]
    actor.rotations=rotatedLegs(actor,next)
    actor.joints=next
  }
  return out
}
