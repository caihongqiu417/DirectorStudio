import type { Diagnostic, ScoreEvent } from './schema.js'

/** 事件按起始帧排序。每个区间记最大结束帧，倒拖只访问仍可能可见的分支。 */
export function timeline(fps:number,diagnostics:Diagnostic[],events:ScoreEvent[],end:number){
  let size=1
  while(size<events.length)size*=2
  const max=new Int32Array(size*2)
  events.forEach((e,i)=>{
    max[size+i]=e.until
    if(e.point)Object.freeze(e.point)
    if(e.params)Object.freeze(e.params)
    Object.freeze(e)
  })
  for(let i=size-1;i;i--)max[i]=Math.max(max[2*i],max[2*i+1])
  function after(frame:number){
    let l=0,r=events.length
    while(l<r){
      const m=(l+r)>>>1
      if(events[m].frame<=frame)l=m+1
      else r=m
    }
    return l
  }
  const between=(prev:number,frame:number)=>events.slice(after(prev),after(frame))
  function sample(frame:number){
    if(!Number.isSafeInteger(frame)||frame<0)throw RangeError('请使用非负整数帧')
    const active:ScoreEvent[]=[]
    function collect(i:number,l:number,r:number){
      if(max[i]<=frame||l>=events.length||events[l].frame>frame)return
      if(r-l===1){active.push(events[l]);return}
      const mid=(l+r)>>>1
      collect(i*2,l,mid)
      collect(i*2+1,mid,r)
    }
    collect(1,0,size)
    return {frame,events:between(frame-1,frame),active}
  }
  return {ok:!diagnostics.some(d=>d.severity==='error'),fps,diagnostics,
    events:Object.freeze(events),end,between,sample}
}
export type Take = ReturnType<typeof timeline>
