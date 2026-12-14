import {add,sub,mul,unit,dist,dot,len,mix,flat,ease} from '../../../../actors/math.mjs'
import {projectFloor} from '../../recheck/fit/case.mjs'

function across(f){
  return unit(flat(sub(f.legs.Left.hip,f.legs.Right.hip)))
}

// Use the horizontal displacement of the driven shin tip, not the original
// heel ball which can remain under the prop. The new footprint is held over
// a complete support phase, including the release of the original collision.
function contact(raw){
  let best=0,event
  for(const f of raw.frames)for(const [side,p] of Object.entries(f.legs)){
    if(!(p.touch||p.impulse>0))continue
    const v=flat(sub(p.actualAnkle,p.ankle))
    if(len(v)>best){best=len(v);event={side,t:f.tick,v}}
  }
  return event
}

function slope(take){
  const sample=projectFloor(take)
  function height(p){
    const h=sample(p)
    if(!h.valid||h.body!==take.metadata.grade.bedId||h.unit!=='m'||h.normal[1]<=.75)
      throw Error('落脚处地面不可用')
    return h.point[1]
  }
  return (a,b,delta)=>{
    if(len(delta)<1e-8)return {foot:a,toe:b}
    const foot=add(a,delta)
    foot[1]+=height(foot)-height(a)
    const forward=unit(flat(sub(b,a))),length=dist(a,b),clear=b[1]-height(b)
    let toe=add(b,delta)
    for(let i=0;i<15;i++){
      const dy=height(toe)+clear-foot[1]
      if(Math.abs(dy)>=length)throw Error('调整后脚掌无法贴坡')
      const p=add(foot,mul(forward,Math.sqrt(length*length-dy*dy)))
      p[1]+=dy
      const error=dist(p,toe)
      toe=p
      if(error<1e-8)return {foot,toe}
    }
    throw Error('贴坡未收敛')
  }
}

export function plant(raw,take,settings){
  const adjust=slope(take)
  const ev=contact(raw)
  if(!ev)return
  const {side,t,v}=ev
  const axis=across(raw.frames[t])
  const offset=add(mul(axis,dot(v,axis)*settings.lateral),mul(sub(v,mul(axis,dot(v,axis))),settings.delay))
  const supports=take.metadata.grade.supports
  const pin=supports.find(c=>c.side===side&&c.end>=t)
  if(!pin||pin.start-t>raw.fps*.5)throw Error('附近没有可用的支撑脚印')
  const start=supports.findLast(c=>c.side===side&&c.end<pin.start)?.end??0
  const end=supports.find(c=>c.side===side&&c.start>pin.end)?.start??raw.frames.length-1
  const prior=supports.findLast(c=>c.side!==side&&c.end<pin.start)?.end??start
  const next=supports.find(c=>c.side!==side&&c.start>pin.end)?.start??end
  const swing=mul(axis,dot(offset,axis)*settings.second)
  const phase=(a,b,i)=>a===b?Number(i>=b):ease((i-a)/(b-a))
  const on=Math.min(t,pin.start)-settings.advance
  const feet=[],centers=[]
  for(const f of raw.frames){
    const i=f.tick
    const weight=phase(Math.max(start,on-settings.approach),on,i)*phase(Math.min(end,pin.end+settings.release),pin.end,i)
    const other=phase(prior+settings.lag,Math.min(pin.end,prior+settings.lag+settings.secondIn),i)*phase(next,Math.min(next-1,pin.end-1),i)
    const pair={}
    for(const [s,p] of Object.entries(f.legs)){
      const bend=mul(sub(v,mul(axis,dot(v,axis))),settings.swingDepth*weight*(1-weight)*4)
      const delta=s===side?add(mul(offset,weight),bend):mul(swing,other)
      pair[s]=adjust(p.ankle,f.joints[s+'Toes'],delta)
    }
    const front=phase(Math.max(start,on-settings.lead),on,i)
    const tail=phase(next,pin.end-settings.retreat,i)
    centers.push(mul(mix(swing,offset,settings.hipDepth),settings.hip*front*tail))
    feet.push(pair)
  }
  return {feet,centers,step:{side,t,pin,offset,swing}}
}
