// Optional performance layer. No game simulation. External contact frames always
// supersede staged blocks; intent alone never authorizes an impact reaction.
import {blockingAt} from './blocking.mjs'
import {smallGroup,groupLooks} from './group.mjs'
const clamp=x=>Math.min(1,Math.max(0,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
import {directing,outcomes} from './action.mjs'
export {directing,outcomes}
// Seconds from the start of an accepted drive, left and right touchdown.
export const driveContacts=Object.freeze([.44,.80])
const strideLimit=.88 // metres, still subject to blocking's spacing and edge checks
const combat=new Set(['cast','charge','brace','impact'])
// Only a staged hit intercepted by a ward can become a hit again. An
// authored block and a host report must survive every subsequent edit.
export function requestedResult(director){
  return director?.source!=='host'&&director?.warded===true&&director.result==='block'?'hit':director?.result
}
export function resolveWards(take){
  if(take.genre!=='fantasy')return take
  const wards=new Map(take.cast.filter(p=>p.wardBy).map(p=>[p.id,p.wardBy]))
  const struck=new Set()
  let changed=false
  const cues=take.cues.map(c=>{
    const d=c.director
    if(!c.skill||!d)return c
    const guard=wards.get(c.target),intent=requestedResult(d)
    const warded=d.source!=='host'&&intent==='hit'&&guard!==undefined&&!struck.has(guard)
    const result=warded?'block':intent
    // A guarded caster may protect others. Only an effective hit breaks
    // their links, and it affects only the cues following this contact.
    if(result==='hit')struck.add(c.target)
    if(result===d.result&&warded===(d.warded===true))return c
    changed=true
    const director={...d,result}
    if(warded)director.warded=true
    else delete director.warded
    return {...c,director}
  })
  return changed?{...take,cues}:take
}
export function directTake(take){
  const cues=take.cues.map(c=>({...c,director:directing(take,c)}))
  return resolveWards({...take,preview:'hero',cues})
}
// Frame numbers in the host report are absolute work frames, on the take clock.
// Imported results are local to each cue so an earlier edit can move them.
export function bindReports(take,reports){
  const keyed=new Map()
  for(const r of reports){
    const c=take.cues[r.index],id=c?.skill
    if(!Number.isInteger(r.index)||!id||r.skill!==id||c.actor!==r.actor||c.target!==r.target||keyed.has(r.index))
      throw Error('技能事件与镜头、演员或目标不匹配')
    const {releaseFrame,contactFrame,result}=r
    const end=c.frame+c.frames
    if(!Number.isInteger(releaseFrame)||releaseFrame<c.frame||releaseFrame>=end||!outcomes.includes(result))throw Error('出手帧或结果无效')
    const contact=['hit','block'].includes(result)
    if(contact?(!Number.isInteger(contactFrame)||contactFrame<releaseFrame||contactFrame>=end):contactFrame!=null)
      throw Error('实际接触必须有镜头内的接触帧，落空不能带接触帧')
    const release=(releaseFrame-c.frame)/take.fps
    const arrival=contact?(contactFrame-c.frame)/take.fps:Math.min(c.frames/take.fps,release+.43)
    keyed.set(r.index,{...c.director,kind:'cast',release,arrival,result,source:'host'})
  }
  return directTake({...take,cues:take.cues.map((c,i)=>keyed.has(i)?{...c,director:keyed.get(i)}:c)})
}

import {strideHeight} from './blocking.mjs'
// Blocking owns the accepted end mark. Re-time only the moving actor between
// its two marks, with each shoe fixed before lift and after touchdown.
function driveStep(take,i,a,t,spread,p){
  const cue=take.cues[i]
  const start=blockingAt(take,cue.frame,spread,strideLimit)[a]
  const end=blockingAt({...take,cues:take.cues.slice(0,i+1)},cue.frame+1.2*take.fps,spread,strideLimit)[a]
  const dx=end.x-start.x,dz=end.z-start.z
  const scale=smallGroup(take)?strideHeight(Math.hypot(dx,dz)):1
  const progress=ease((t-.125)/.66)
  p.x=start.x+dx*progress
  p.z=start.z+dz*progress
  if(smallGroup(take))p.yaw=start.yaw+(end.yaw-start.yaw)*progress
  const swing=driveContacts.map((land,j)=>{
    const lift=j?driveContacts[0]:.12
    const u=clamp((t-lift)/(land-lift))
    const advance=ease(u)-progress
    const yaw=start.yaw+(end.yaw-start.yaw)*ease(u)-p.yaw
    return {x:dx*advance,y:scale*(j?.084:.102)*Math.sin(Math.PI*u)**1.5,z:dz*advance,phase:u,yaw}
  })
  p.step={swing,phase:clamp(t/.92),forward:1,distance:Math.hypot(dx,dz)}
}
export function choreograph(take,frame,spread=1){
  const i=Math.max(0,take.cues.findLastIndex(c=>frame>=c.frame))
  const cue=take.cues[i],t=(frame-cue.frame)/take.fps,duration=cue.frames/take.fps
  const a=take.cast.findIndex(p=>p.id===cue.actor),b=take.cast.findIndex(p=>p.id===cue.target)
  const info=directing(take,cue)
  const {release,arrival,side,strength,kind,result}=info
  if(take.genre==='fantasy')return {poses:blockingAt(take,frame,spread),a,b,info,i,t,duration,cue}
  const group=smallGroup(take)
  const spacing=group?spread:spread*1.84
  const poses=blockingAt(take,frame,spacing,strideLimit)
  if(kind==='drive'&&cue.action==='approach'&&poses[a].step){
    driveStep(take,i,a,t,spacing,poses[a])
    if(group)groupLooks(take,frame,poses)
  }
  // A conversation can include an urgent approach without turning every
  // listener into a combatant. Carry an action stance across cuts only for
  // performers involved in the action, including their recovery frames.
  const kinds=take.cues.map(c=>directing(take,c).kind)
  const stances=poses.map(()=>0)
  for(const [n,c] of take.cues.entries()){
    if(!combat.has(kinds[n])){
      if(kinds[n]!=='drive'&&kinds[n]!=='evade')continue
      // A later, unrelated skill must not change an earlier walk into a lunge.
      if(group&&![n-1,n+1].some(j=>combat.has(kinds[j])&&
        (take.cues[j].actor===c.actor||take.cues[j].target===c.actor)))continue
    }
    const s=(frame-c.frame)/take.fps
    const value=ease((s+1.12)/.86)*ease((c.frames/take.fps+1.24-s)/.96)
    for(const [j,{id}] of take.cast.entries()){
      if(!group||id===c.actor||id===c.target)stances[j]=Math.max(stances[j],value)
    }
  }
  const alive=t>=0&&t<duration
  for(const [j,p] of poses.entries()){
    const stance=stances[j]
    if(group&&!stance)continue
    const ready={kind:'ready',t,duration,stance,side:j%2?1:-1,strength:group?.82*stance:.82}
    if(group&&stance>0)p.kinetics={...ready,strength:0}
    if(!alive||j!==a&&j!==b)continue
    if(stance>0)p.kinetics=ready
    if(j===a&&kind!=='talk'&&(kind!=='drive'||p.step)){
      const length=kind==='drive'?Math.min(duration,1.2):duration
      if(t<length)p.kinetics={kind,t,duration:length,accent:kind==='drive'?driveContacts[0]:release,side,strength,stance}
    }else if(j===a&&kind==='drive'&&t>=1.2&&stance>0){
      p.kinetics={...ready,t:t-1.2,duration:duration-1.2}
    }
    if(j===b&&kind==='cast'){
      if(result==='miss'||result==='block'){
        const offset=Math.max(0,arrival-(result==='block'?.58:.47))
        if(t>=offset)p.kinetics={kind:result==='block'?'brace':'evade',t:t-offset,duration:duration-offset,accent:arrival-offset,side:-side,strength,stance}
      }else if(result==='hit'&&t>=arrival){
        // Start the recoil on the contact frame, never in anticipation of a hit.
        p.kinetics={kind:'impact',t:t-arrival,duration:duration-arrival,accent:Math.min(.16,(duration-arrival)*.36),side:-side,strength,stance}
      }
    }
  }
  return {poses,a,b,info,i,t,duration,cue}
}
