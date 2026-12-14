import {optionsFor as guardOptions,signature} from '../portguard/index.mjs'
import {approach,turn} from './turn.mjs'
import {capture,compare} from './metrics.mjs'

export {signature}
export function optionsFor(source){
  return guardOptions(source).map(o=>({...o,action:'push',label:'贴坡 · 试保留推箱方向',
    note:'先比较起推帧、箱子方向和路程。转膝可能把持续推挤变成短碰，确认后才另存。'}))
}

export function judge(a,b,change,priority='distance'){
  const reasons=[]
  const distance=priority==='distance'
  if(b.shin>=a.shin*.5||b.shin>(distance?12:8)||b.sole>(distance?4:1))reasons.push('腿脚目标入箱超限')
  if(b.pad>.2||b.shaft>.2)reasons.push('受力代理入箱超限')
  if(b.support>.01||b.footBelow>Math.min(2,a.footBelow+.1))reasons.push('支撑或脚掌穿地超限')
  for(const key of ['heelDrift','toeDrift'])if(b[key]>Math.min(1.5,a[key]+.1))reasons.push('支撑漂移增加')
  if(b.stanceError>Math.min(2.5,a.stanceError+.15)||b.heelError>(distance?20:15)||
    b.knee>16||b.ankle>16)reasons.push('受力后腿脚跟随偏差过大')
  if(b.gate!==a.gate||b.cloth!==a.cloth||JSON.stringify(b.contacts)!==JSON.stringify(a.contacts))
    reasons.push('其他物件、门或布料接触变化')
  if(!!a.wet!==!!b.wet||!!a.boxWet!==!!b.boxWet||Math.abs(a.wet-b.wet)>2||b.boxLowest<a.boxLowest-.03)
    reasons.push('涉水或箱体高度异常')
  if(change.onset===null||Math.abs(change.onset)>2||change.overlap<Math.max(2,Math.ceil(a.ticks.length*.25)))
    reasons.push('推箱接触时机变化过大')
  if(change.angle>15||change.retained<(distance ? .8 : .5)||change.retained>1.15||
    change.endpoint>a.travel*(distance ? .25 : .5)||change.peak>a.travel*1.25)reasons.push('箱子方向或路程未保留')
  return [...new Set(reasons)]
}

const variants=[
  {moveMM:20,degrees:25},{moveMM:30,degrees:30},{moveMM:35,degrees:30},
  {moveMM:40,degrees:32},{moveMM:40,degrees:32,toe:2},{moveMM:40,degrees:32,toe:4}
]

async function preview(original,candidate,info){
  const draft=structuredClone(candidate)
  const before=await signature(original),after=await signature(draft)
  const p={...info,signature:before,candidate:after,project:structuredClone(draft)}
  let stage=0
  const change=async (from,current,expected,next)=>{
    if(stage!==from||await signature(current)!==expected||stage!==from)throw Error('版本或确认状态已变化')
    stage++
    return structuredClone(next)
  }
  return Object.defineProperties(p,{
    approve:{value:async current=>{
      if(await signature(p.project)!==after)throw Error('预览已被改动')
      return change(0,current,before,draft)
    }},
    undo:{value:current=>change(1,current,after,original)}
  })
}

export async function tryPush(source,request,open,progress=()=>{}){
  const {id,boxId,signature:expected,priority='distance',axis}=request
  const original=structuredClone(source)
  if(!expected||await signature(original)!==expected)throw Error('原工程签名不符')
  if(!optionsFor(original).some(o=>o.id===id&&o.boxId===boxId))throw Error('需要已绑定的贴坡腿脚与可独立移动的箱体')
  if(!['distance','clearance'].includes(priority))throw Error('请选择保留距离或降低穿插')
  const solve=(t,i)=>capture(t,{id,boxId},open,tick=>progress(i,tick))
  const baseline=solve(original,0),before=baseline.stats
  const attempts=[],info={priority,before,attempts}
  if(before.shin<=10||before.travel<100||before.ticks.length<2)
    return {...info,note:'没有发现深度穿入并明显推动箱体的动作，保留原作。'}
  const plan=approach(original,{id,axis},baseline)
  if(!plan)return {...info,note:'没有可核验的侧向接触，保留原作。'}
  let best
  for(const [i,params] of variants.entries()){
    let trial
    try{trial=turn(original,plan,params)}
    catch(e){attempts.push({params,rejected:[e.message]});continue}
    const next=solve(trial.project,i+1),after=next.stats
    const change=compare(baseline,next)
    const rejected=judge(before,after,change,priority)
    if(!next.contacts.some(c=>c.side===plan.side&&c.part==='Shin'&&before.ticks.includes(c.tick)))
      rejected.push('原来推箱的小腿没有在对应时段触箱')
    const rank=priority==='distance'?change.endpoint+change.rms:after.sole+after.shin
    const row={geometry:trial.geometry,after,change,rejected}
    attempts.push(row)
    if(!rejected.length&&(!best||rank<best.rank))best={...row,rank,project:trial.project}
  }
  if(!best)return {...info,note:'没有同时满足推箱、地面和接触要求的方案。保留原作。'}
  const {project,geometry,change,after}=best
  const summary=s=>({shin:{depth:s.shin,tick:s.tick,side:s.side},sole:{depth:s.sole},drift:s.heelDrift,hit:!!s.hits})
  project.metadata.kneeAdjustment={strategy:'push',id,boxId,previous:expected,priority,geometry,
    before:summary(before),after:summary(after),change,pathMm:change.peak}
  const note='箱移 '+before.travel.toFixed(0)+' → '+after.travel.toFixed(0)+' 毫米，方向差 '+change.angle.toFixed(1)+
    '°。接触 '+before.ticks.length+' → '+after.ticks.length+' 帧，最大同帧偏移 '+change.peak.toFixed(0)+
    ' 毫米。小腿入箱 '+after.shin.toFixed(2)+'、脚掌 '+after.sole.toFixed(2)+' 毫米。请复看转膝与推箱时机。'
  return preview(original,project,{...info,after,change,geometry,note})
}
