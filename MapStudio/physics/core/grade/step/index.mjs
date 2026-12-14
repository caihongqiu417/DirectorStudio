import {dist,len,sub,mix} from '../../../actors/math.mjs'
import {projectFloor} from '../recheck/fit/case.mjs'
import {segmentGap} from '../recheck/fit/gap.mjs'
import {footPath,steps,sides,supported} from './path.mjs'

const both=(c,id)=>c.a===id||c.b===id
const deep=d=>Math.max(0,-1000*d)
const peak=(list,key)=>list.reduce((p,q)=>p[key]>=q[key]?p:q)
const max=a=>a.reduce((v,x)=>Math.max(v,x),0)
const horizontal=(a,b)=>1000*Math.hypot(a[0]-b[0],a[2]-b[2])

export function optionsFor(take){
  const {grade,levelWalk,legAdjustment,stepAdjustment,labels}=take?.metadata??{}
  const id=grade?.id,rigid=take?.systems?.rigid
  const rig=take?.systems?.actors?.tracks?.[id]?.rig
  if(!id||!levelWalk||!grade?.supports?.length||stepAdjustment||legAdjustment?.id!==id||
    !(rig?.heel>0&&rig?.toe>0&&rig.heel>=rig.toe)||!rigid?.bodies)return []
  const proxies=rigid.proxies?.filter(p=>p.actor===id)??[]
  if(!sides.every(side=>proxies.some(p=>p.joint===side+'Shin'&&p.end===side+'Foot'&&p.radius>0)&&
    proxies.some(p=>p.joint===side+'Foot'&&p.shapes?.length>1&&p.shapes.every(s=>s.type==='sphere'))))return []
  const bound=new Set(rigid.joints?.flatMap(j=>[j.parent,j.child]))
  const bodies=take.systems.scene?.scene?.bodies??[]
  return rigid.bodies.filter(b=>b.mode==='dynamic'&&!b.ground&&!bound.has(b.id)&&
    (b.shapes?.length===1?b.shapes[0]:b.shape)?.type==='box'&&
    bodies.some(s=>s.id===b.id&&s.proxies?.length===1&&s.proxies[0].kind==='box'))
    .map(b=>({action:'step',id,boxId:b.id,label:'贴坡 · 调整脚步避开'+(labels?.[b.id]||'箱体'),
      note:'只调整摆动脚。保留承重和地形，重新计算碰物，留意擦碰时长与箱子去向。'}))
}

// Correct only the strongest continuous contact in a swing. The prop can turn
// during the first push, invalidating the normal for a second contact.
export function strongest(events){
  if(!events.length)return []
  const hit=events.reduce((a,b)=>a.start<=b.start?a:b)
  const leg=events.filter(e=>e.side===hit.side).sort((a,b)=>a.t-b.t)
  let begin=leg.indexOf(hit),end=begin
  while(begin>0&&leg[begin].t===leg[begin-1].t+1)begin--
  while(end+1<leg.length&&leg[end+1].t===leg[end].t+1)end++
  return leg.slice(begin,end+1)
}

function measure(project,{id,boxId},open,report,observe){
  const supports=project.metadata.grade.supports
  const rig=project.systems.actors.tracks[id].rig
  const proxies=project.systems.rigid.proxies.filter(p=>p.actor===id)
  const radius=Object.fromEntries(sides.map(s=>[s,proxies.find(p=>p.joint===s+'Shin').radius]))
  const boxes=[],points=[],rows=[]
  const timeline=open(project)
  try{
    for(let t=0;t<timeline.length;t++){
      if(t%24===0)report(t)
      const frame=timeline.at(t)
      observe?.(project,frame)
      const {rigid,cloth,environment}=frame.channels
      const box=frame.bodies.find(b=>b.id===boxId)?.proxies?.[0]
      if(box?.kind!=='box')throw Error('未找到实际求解的独立箱体')
      boxes.push(box)
      const joints=frame.actors.find(a=>a.id===id).joints
      const feet={}
      for(const side of sides){
        const [k,a,b]=['Shin','Foot','Toes'].map(part=>joints[side+part])
        const heel=rigid.proxies.find(p=>p.actor===id&&p.joint===side+'Foot')
        const shin=deep(segmentGap(k,a,radius[side],radius[side],box))
        const sole=deep(segmentGap(a,b,rig.heel,rig.toe,box))
        feet[side]=heel.position
        points.push({tick:t,side,shin,sole,heelError:heel.error*1000})
      }
      const contact=rigid.contacts.some(c=>both(c,boxId)&&c.impulse>1e-7&&proxies.some(p=>both(c,p.id)))
      const other=JSON.stringify([rigid.joints?.map(j=>j.value),cloth?.items?.map(c=>c.vertices),
        !!environment?.contacts?.some(c=>c.actor===id&&c.kind==='water')])
      rows.push({feet,other,contact})
    }
  }finally{timeline.dispose()}
  const worst=k=>{
    const p=peak(points,k)
    return {tick:p.tick,side:p.side,depth:p[k]}
  }
  const drift=max(supports.map(({side,start,end})=>
    max(rows.slice(start,end+1).map(row=>horizontal(rows[start].feet[side],row.feet[side])))))
  const stats={shin:worst('shin'),sole:worst('sole'),heelError:peak(points,'heelError').heelError,
    drift,hit:rows.some(r=>r.contact),over1:points.filter(p=>p.sole>1).length,
    over5:points.filter(p=>p.sole>5).length,energy:points.reduce((e,p)=>e+p.sole*p.sole,0)}
  return {stats,boxes,rows}
}

// Check the target heel, toe, and intermediate pads against the original
// triangles. The shot rig can still differ under load, so measure that too.
export function clearance(source,project,{id},edits){
  const sample=projectFloor(source)
  const {supports,bedId}=source.metadata.grade
  const {heel,toe}=source.systems.actors.tracks[id].rig
  const leg=(take,t,s)=>{
    const j=take.frames[t].actors.find(a=>a.id===id).joints
    return ['Thigh','Shin','Foot','Toes'].map(k=>j[s+k])
  }
  let floorMM=0,lengthMM=0,deltaMM=0,maxShiftMM=0
  for(const {tick,side,shift} of edits){
    if(supported(supports,tick,side))throw Error('承重时不能移动脚步')
    const a=leg(source,tick,side),b=leg(project,tick,side)
    for(let i=0;i<3;i++)lengthMM=Math.max(lengthMM,1000*Math.abs(dist(a[i],a[i+1])-dist(b[i],b[i+1])))
    for(let i=0;i<=8;i++){
      const f=i/8
      const gap=leg=>{
        const p=mix(leg[2],leg[3],f)
        const hit=sample(p)
        if(!hit.valid||hit.body!==bedId||hit.unit!=='m')throw Error('脚掌超出可确认的地形')
        return 1000*(p[1]-hit.point[1]-(heel+(toe-heel)*f))
      }
      const before=gap(a),after=gap(b)
      floorMM=Math.max(floorMM,(i===0||i===8)?Math.abs(after-before):Math.min(before,0)-after)
    }
    maxShiftMM=Math.max(maxShiftMM,1000*len(shift))
    for(const t of [tick-1,tick+1]){
      const prior=edits.find(e=>e.tick===t&&e.side===side)?.shift??[0,0,0]
      deltaMM=Math.max(deltaMM,dist(shift,prior)*1000)
    }
  }
  return {lengthMM,floorMM,deltaMM,maxShiftMM}
}

export function judge(a,b,pathMm,otherChanged){
  const rejected=[]
  if(b.sole.depth>=a.sole.depth-1e-6)rejected.push('脚掌穿入没有减轻')
  if(b.shin.depth>a.shin.depth+1e-6)rejected.push('小腿穿入增加')
  if(b.heelError>a.heelError+.1)rejected.push('脚跟追随偏差增加')
  if(b.energy>a.energy||b.over5>a.over5)rejected.push('整段脚掌穿入加重')
  if(b.drift>a.drift+.1)rejected.push('承重脚跟滑动增加')
  if(pathMm>100)rejected.push('物件偏离原路径超过 10 厘米')
  if(a.hit!==b.hit)rejected.push('碰物状态改变')
  if(otherChanged)rejected.push('关节、布料或演员涉水改变')
  return rejected
}

export function tryStep(source,{id,boxId},open,report=()=>{},observe){
  if(!optionsFor(source).some(c=>c.id===id&&c.boxId===boxId))throw Error('请先确认贴坡和腿脚驱动，并选独立箱体')
  const opts={id,boxId}
  const prior=measure(source,opts,open,t=>report(1,t))
  const before=prior.stats
  const events=strongest(steps(source,opts,prior.boxes))
  if(!events.length)return {before,note:'未发现可调整的摆动脚穿入，保留当前镜头。'}
  const attempts=[]
  let best
  const trials=[{speed:.096,advance:1/48},{speed:.384,advance:1/24}]
  for(const [i,settings] of trials.entries()){
    let candidate,geometry
    try{
      candidate=footPath(source,opts,events,settings)
      geometry=clearance(source,candidate.project,opts,candidate.edits)
      if(geometry.lengthMM>.001||geometry.floorMM>.01||geometry.deltaMM*source.fps>450)
        throw Error('骨长、地形或帧间变化超过试拍范围')
    }catch(e){
      attempts.push({settings,geometry,rejected:[e.message]})
      continue
    }
    const {project}=candidate
    const next=measure(project,opts,open,t=>report(2+i,t),observe)
    const pathMm=max(next.boxes.map((b,t)=>1000*dist(b.position,prior.boxes[t].position)))
    const otherChanged=next.rows.some((r,t)=>r.other!==prior.rows[t].other)
    const rejected=judge(before,next.stats,pathMm,otherChanged)
    attempts.push({settings,geometry,...next.stats,pathMm,rejected})
    if(!rejected.length&&(!best||next.stats.sole.depth<best.after.sole.depth))
      best={project,settings,geometry,pathMm,after:next.stats}
  }
  if(!best)return {before,attempts,note:'脚步调整未通过复核，保留当前镜头。'+[...new Set(attempts.flatMap(a=>a.rejected))].join('。')}
  const {project,settings,geometry,pathMm,after}=best
  project.metadata.stepAdjustment={id,boxId,before,after,settings,geometry,pathMm,attempts}
  const f=v=>v.toFixed(2)
  return {project,note:'脚掌最大穿入 '+f(before.sole.depth)+' → '+f(after.sole.depth)+' 毫米。超过 1 毫米的单脚帧数 '+
    before.over1+' → '+after.over1+'。箱体最大偏移 '+f(pathMm)+' 毫米。'}
}
