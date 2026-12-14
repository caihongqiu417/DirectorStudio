import {capture,compare} from '../push/metrics.mjs'
import {signature} from '../portguard/index.mjs'
export {signature}

const check=(ok,message)=>{if(!ok)throw Error(message)}
const positive=v=>Number.isFinite(v)&&v>0
const timings=(ticks,fps)=>{
  let longest=0,run=0
  for(let i=0;i<ticks.length;i++){
    run=ticks[i]===ticks[i-1]+1?run+1:1
    longest=Math.max(longest,run)
  }
  return {first:ticks[0]??null,last:ticks.at(-1)??null,count:ticks.length,longest,ms:1000*ticks.length/fps}
}
const ticksFor=(data,side)=>[...new Set(data.contacts.filter(c=>c.side===side&&c.impulse>1e-7).map(c=>c.tick))].sort((a,b)=>a-b)
const diff=(a,b)=>b===null||a===null?null:b-a
const hit=(data,side)=>data.contacts.filter(c=>!side||c.side===side).reduce((sum,c)=>sum+c.impulse,0)
const mean=x=>x.reduce((s,n)=>s+n,0)/x.length
const norm=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))*1000
function valid(data,n){
  const {stats,centers,contacts}=data
  const vector=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)
  check(centers.length===n&&centers.every(vector),'帧数或箱体位置无效')
  check(contacts.every(c=>Number.isInteger(c.tick)&&c.tick>=0&&c.tick<n&&positive(c.impulse)&&
    typeof c.side==='string'&&c.side.length),'接触记录无效')
  const world=[0,2].map(i=>1000*(centers.at(-1)[i]-centers[0][i]))
  check(stats.vector?.length===2&&world.every((v,i)=>Math.abs(v-stats.vector[i])<1e-5)&&
    Math.abs(Math.hypot(...world)-stats.travel)<1e-5,'箱子位移与逐帧记录不一致')
  const ticks=[...new Set(contacts.map(c=>c.tick))].sort((a,b)=>a-b)
  check(JSON.stringify(ticks)===JSON.stringify(stats.ticks),'接触帧与冲量不一致')
  for(const k of ['shin','sole','pad','shaft','knee','ankle','heelError','stanceError','support','heelDrift',
    'toeDrift','footBelow','gate','cloth','wet','boxWet','wave','boxLowest','travel']){
    check(Number.isFinite(stats[k]),'缺少可核验的测量 '+k)
  }
}

// No frame alignment, retiming or normalisation by the candidate's travel.
// Project both tracks onto the reference direction from the same pre-hit pose.
export function reviewTime(original,test,{fps,trace=false}={}){
  const n=original.centers.length
  check(positive(fps)&&n>1,'请提供作品帧率和完整镜头')
  valid(original,n)
  valid(test,n)
  const a=original.stats,b=test.stats
  const start=timings(a.ticks,fps),end=timings(b.ticks,fps)
  check(start.count>0&&a.travel>0,'原版没有可核实的推箱接触和路径')
  const tolerance=Math.max(1,Math.round(fps/12))
  const base=original.centers[Math.max(0,start.first-1)]
  const final=original.centers[n-1]
  const x=final[0]-base[0],z=final[2]-base[2],travel=Math.hypot(x,z)
  check(travel>.01,'原版推箱净移不足一厘米，无法比较推进方向')
  const advance=p=>1000*((p[0]-base[0])*x+(p[2]-base[2])*z)/travel
  const times=original.centers.map((p,tick)=>({
    tick,error:norm(p,test.centers[tick]),original:advance(p),candidate:advance(test.centers[tick]),
    before:a.ticks.includes(tick),after:b.ticks.includes(tick)
  }))
  const rows=times.slice(start.first)
  const crossing=(key,threshold)=>{
    const held=Math.max(1,Math.round(fps/12))
    const i=rows.findIndex((r,j)=>j+held<=rows.length&&rows.slice(j,j+held).every(v=>v[key]>=threshold))
    return i<0?null:rows[i].tick
  }
  const levels=[.25,.5,.75].map(fraction=>{
    const threshold=1000*travel*fraction
    const before=crossing('original',threshold),after=crossing('candidate',threshold)
    return {fraction,threshold,before,after,delta:diff(before,after)}
  })
  const change=compare(original,test)
  const union=start.count+end.count-change.overlap
  const recall=change.overlap/start.count,iou=change.overlap/union
  const bySide=[...new Set(original.contacts.map(r=>r.side))].map(side=>{
    const before=ticksFor(original,side),after=ticksFor(test,side)
    const overlap=after.filter(t=>before.includes(t)).length
    return {side,before,after,overlap,impulseBefore:hit(original,side),impulseAfter:hit(test,side)}
  })
  const last=diff(start.last,end.last)
  const active=times.slice(start.first,start.last+1)
  const peak=times[change.peakTick]
  const lead=rows.reduce((a,b)=>a.candidate-a.original>=b.candidate-b.original?a:b)
  const activeRms=Math.sqrt(mean(active.map(p=>p.error**2)))
  const path=[],pose=[],scene=[]
  if(end.count===0||Math.abs(change.onset)>tolerance||Math.abs(last)>tolerance)path.push('起推或松开时间改变')
  if(recall<.8||iou<.75||end.longest<.8*start.longest)path.push('接触时长或重合不足')
  if(bySide.some(s=>s.before.length>tolerance&&s.overlap<.6*s.before.length))path.push('原有参与腿缺少对应接触')
  if(levels.some(m=>m.before!==null&&(m.after===null||Math.abs(m.delta)>tolerance)))path.push('推进过早、过晚或未到达')
  if(change.peak>100||activeRms>60)path.push('同帧箱位偏离原路径')
  if(change.angle>15||change.endpoint>100||change.retained<.8||change.retained>1.2)path.push('终点或方向偏差过大')
  if(b.shin>12||b.sole>4||b.pad>.2||b.shaft>.2)pose.push('腿脚或受力代理入箱超限')
  if(b.knee>16||b.ankle>16||b.heelError>20||b.stanceError>Math.min(2.5,a.stanceError+.15))pose.push('腿脚跟随偏差过大')
  if(b.support>.01||b.footBelow>Math.min(2,a.footBelow+.1)||
    ['heelDrift','toeDrift'].some(k=>b[k]>Math.min(1.5,a[k]+.1)))pose.push('支撑漂移或脚掌穿地超限')
  if(a.cloth!==b.cloth||a.gate!==b.gate||JSON.stringify(a.contacts)!==JSON.stringify(b.contacts))
    scene.push('门、布或其它物体接触改变')
  if(!!a.wet!==!!b.wet||!!a.boxWet!==!!b.boxWet||Math.abs(a.wet-b.wet)>tolerance||
    Math.abs(a.boxWet-b.boxWet)>tolerance||Math.abs(a.wave-b.wave)>3||b.boxLowest<a.boxLowest-.03)
    scene.push('水域接触或箱体高度变化')
  const reasons=[...path,...pose,...scene]
  return {accepted:!reasons.length,pathAccepted:!path.length,poseAccepted:!pose.length,sceneAccepted:!scene.length,
    reasons,path,pose,scene,start,end,recall,iou,bySide,levels,last,change,activeRms,peak,
    aheadMM:lead.candidate-lead.original,aheadTick:lead.tick,impulseBefore:hit(original),impulseAfter:hit(test),
    ...(trace?{times}:{})}
}

const fixed=t=>({format:t.format,bodies:t.bodies,fps:t.fps,frames:t.frames.map(f=>({...f,actors:undefined})),systems:t.systems,
  dynamicIds:t.dynamicIds,scene:t.metadata.sceneBase,actor:t.metadata.grade.id,rig:t.metadata.grade.geometry})
export async function createTimeReview(source,options,open){
  const original=structuredClone(source)
  const {id,boxId,signature:expected}=options
  check(expected&&expected===await signature(original),'原版签名已变化')
  check(id===original.metadata.grade.id&&original.systems.rigid.bodies.some(b=>b.id===boxId&&b.mode==='dynamic'),
    '需要已绑定的贴坡演员和动态箱体')
  const lock=await signature(fixed(original))
  const eligible=t=>t.metadata.grade.supports?.length&&t.frames.every(f=>f.actors?.length===1&&f.actors[0].id===id)
  check(eligible(original),'原作需要单人连续步行和可核验的支撑期')
  const base=capture(original,{id,boxId},open)
  return async (candidate,{trace=false}={})=>{
    const copy=structuredClone(candidate)
    check(eligible(copy),'演员或支撑期缺失')
    check(lock===await signature(fixed(copy)),'帧率、物件、系统或手排事件改变，不能沿用同一版比较')
    const actual=capture(copy,{id,boxId},open)
    return {...reviewTime(base,actual,{fps:copy.fps,trace}),before:structuredClone(base.stats),after:actual.stats,
      signature:expected,candidate:await signature(copy)}
  }
}
