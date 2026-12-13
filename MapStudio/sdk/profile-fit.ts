import {clamp} from './geometry.js'

/** Stations are equally spaced in horizontal metres. A pin fixes both
 * bounds. Water sets only the lower bound. */
export type Station={target:number,low:number,high:number,reason?:string}

function smooth(values:number[],pitch:number,radius:number){
  const reach=Math.min(values.length-1,Math.ceil(radius/pitch))
  const weights=Array.from({length:reach+1},(_,k)=>.5+.5*Math.cos(Math.PI*Math.min(1,k*pitch/radius)))
  return values.map((_,i)=>{
    let sum=0,total=0
    for(let j=Math.max(0,i-reach);j<=Math.min(values.length-1,i+reach);j++){
      const w=weights[Math.abs(j-i)]
      sum+=w*values[j]
      total+=w
    }
    return sum/total
  })
}

/** Suppress short crests on an already feasible profile. Extend the grade
 * through each endpoint with an odd reflection about its height, so even
 * a short, constant ramp stays a ramp and the order of drawing is irrelevant.
 * The 8 m half-window trades off 1 m grade breaks against extra edge fill.
 * A second projection retains all fixed elevations and limits each station
 * to 0.30 m of extra cut or fill relative to the first feasible solution. */
function fair(y:number[],pitch:number,low:number[],high:number[],project:(v:number[])=>number[]){
  const radius=8,allowance=.30
  const n=y.length-1,reach=Math.min(n,Math.ceil(radius/pitch))
  const a=Array.from({length:reach},(_,j)=>2*y[0]-y[reach-j])
  const b=Array.from({length:reach},(_,j)=>2*y[n]-y[n-1-j])
  const candidate=smooth(a.concat(y,b),pitch,radius).slice(reach,reach+n+1)
  // The two translated copies of y also satisfy the per-segment rise
  // constraints. Their intersection with the feasible band still contains y.
  for(let i=0;i<=n;i++){
    low[i]=Math.max(low[i],y[i]-allowance)
    high[i]=Math.min(high[i],y[i]+allowance)
  }
  return project(candidate)
}

/** For each station find the strongest bound transmitted from either
 * direction. delta[i] is the permitted absolute rise across segment i. */
function envelope(input:number[],delta:number[],lower:boolean){
  const out=input.slice()
  const extend=(a:number,b:number,d:number)=>lower?Math.max(a,b-d):Math.min(a,b+d)
  for(let i=1;i<out.length;i++)out[i]=extend(out[i],out[i-1],delta[i-1])
  for(let i=out.length-2;i>=0;i--)out[i]=extend(out[i],out[i+1],delta[i])
  return out
}

export class GradeConflict extends Error {
  constructor(message:string, readonly roadId:string, readonly percent?:number){super(message)}
}

// Called only on a failed solve. Test all stations together, including level
// turns and one-sided water bounds. The first conflicting pair can understate
// what the rest of the route requires. Never use this to change the input.
function minimumPercent(rows:Station[],pitch:number,level:Uint8Array,limit:number){
  let lo=Math.floor(limit*100)+1,hi=101
  while(lo<hi){
    const p=Math.floor((lo+hi)/2)
    const low=envelope(rows.map(r=>r.low),Array.from(level,v=>v?0:pitch*(p/100)),true)
    if(low.every((y,i)=>y<=rows[i].high+1e-8))hi=p
    else lo=p+1
  }
  return lo<=100?lo:undefined
}

/** A level segment has zero permitted rise, but its height remains free.
 * This joins the inner sectors of a turn without inventing a new fixed point.
 * Prefer a short vertical transition at fixed stations and flat sections.
 * A tight approach can shorten this transition, never raise the grade limit. */
export function fitProfile(name:string,rows:Station[],pitch:number,limit:number,level:Uint8Array,roadId=''){
  const n=rows.length-1
  const distance=rows.map((r,i)=>r.reason||level[i]||level[i-1]?0:Infinity)
  for(let i=1;i<=n;i++)distance[i]=Math.min(distance[i],distance[i-1]+pitch)
  for(let i=n-1;i>=0;i--)distance[i]=Math.min(distance[i],distance[i+1]+pitch)
  for(const transition of [1.5,.75,0]){
    const delta=Array.from({length:n},(_,i)=>{
      if(level[i])return 0
      const d=Math.min(distance[i],distance[i+1])+pitch/2
      return limit*pitch*(transition?Math.min(1,d/transition):1)
    })
    const low=envelope(rows.map(r=>r.low),delta,true)
    const high=envelope(rows.map(r=>r.high),delta,false)
    const bad=rows.findIndex((r,i)=>low[i]>high[i]+1e-8)
    if(bad!==-1){
      if(transition)continue
      // Recover the two limiting constraints only on this exceptional path.
      const source=(values:number[],lower:boolean)=>{
        let i=bad
        const bound=(k:number)=>lower?rows[k].low:-rows[k].high
        const value=(k:number)=>lower?values[k]:-values[k]
        if(value(i)<=bound(i)+1e-8)return i
        const dir=i&&value(i-1)-delta[i-1]>=value(i)-1e-8?-1:1
        while(i+dir>=0&&i+dir<=n&&value(i)>bound(i)+1e-8)i+=dir
        return i
      }
      const a=source(low,true),b=source(high,false)
      const label=(i:number)=>(rows[i].reason??'水面')+'（'+(i*pitch).toFixed(1)+' 米处）'
      throw new GradeConflict('「'+name+'」的'+label(a)+'与'+label(b)+'无法满足 '+Number((limit*100).toFixed(2))+'% 限坡。请延长道路、调整连接位置或改用台阶。',
        roadId,minimumPercent(rows,pitch,level,limit))
    }
    // min/max of profiles respecting the same per-segment limit also
    // respects it. Project each smoothed target back into the feasible band.
    const bound=(input:number[])=>input.map((v,i)=>clamp(v,low[i],high[i]))
    const project=(input:number[])=>{
      const objective=bound(input)
      const a=envelope(objective,delta,true),b=envelope(objective,delta,false)
      return bound(a.map((v,i)=>(v+b[i])/2))
    }
    let y=project(smooth(rows.map(r=>r.target),pitch,2.5))
    for(let i=0;i<2;i++)y=project(smooth(y,pitch,2))
    return fair(y,pitch,low,high,project)
  }
  throw Error('「'+name+'」无法求解纵坡，请检查地形和路径。')
}
