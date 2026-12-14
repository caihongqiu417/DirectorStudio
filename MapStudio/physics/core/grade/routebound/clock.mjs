import {grounded} from '../sustain/phase.mjs'

const check=(v,m)=>{if(!v)throw Error(m)}

// A window follows each impulse exceeding a fraction of the measured
// peak. Keep the original cadence where the performer is free to move.
export function clock(source,raw,{threshold=.7,before=3,after=2,ramp=2,stretch=2,first=stretch}={}){
  check([threshold,before,after,ramp,stretch,first].every(Number.isFinite)&&threshold>0&&threshold<=1&&
    before>=0&&after>=0&&ramp>0&&stretch>=1&&first>=1&&stretch<=5&&first<=5,'受力时钟参数无效')
  const scale=source.fps/24
  check(scale>0&&Number.isFinite(scale)&&source.frames.length>=2&&
    source.frames.length===raw.frames.length,'工程长度与受力轨不符')
  const load=raw.frames.map(f=>f.contacts.reduce((s,c)=>s+c.impulse,0))
  check(load.every(v=>v>=0&&Number.isFinite(v)),'受力数据异常')
  const peak=Math.max(...load)
  if(!(peak>0))return
  const ranges=[]
  for(const [i,weight] of load.entries()){
    if(weight<peak*threshold)continue
    const start=Math.max(0,i-before*scale),end=Math.min(load.length-1,i+after*scale)
    const prev=ranges.at(-1)
    if(prev&&prev.end>=start)prev.end=end
    else ranges.push({start,end,stretch:ranges.length?stretch:first})
  }
  const span=ramp*scale
  const samples=[0]
  for(let i=0;i<load.length-1;i++){
    const t=i+.5
    const w=Math.max(...ranges.map(({start,end,stretch})=>
      Math.max(0,Math.min(1,(t-start+span)/span,(end-t+span)/span))*(stretch-1)))
    samples.push(samples.at(-1)+1+w)
  }
  const end=samples.at(-1),n=Math.round(end)
  check(n<=3*load.length,'延长超过原镜头三倍')
  const phase=[0]
  let j=1
  for(let i=1;i<n;i++){
    const at=i*end/n
    while(samples[j]<at)j++
    phase.push(j-1+(at-samples[j-1])/(samples[j]-samples[j-1]))
  }
  phase.push(source.frames.length-1)
  return {ranges,peak,phase}
}

export function stretchWalk(source,raw,options){
  const time=clock(source,raw,options)
  if(!time)return
  const {project,history}=grounded(source,raw.id,time.phase)
  return {project,history,time}
}
