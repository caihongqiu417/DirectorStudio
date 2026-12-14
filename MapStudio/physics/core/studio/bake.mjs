// Cache only the channels displayed by this CPU review viewport.
import {renderBodies} from '../screen/geometry.mjs'
import {animationGap} from '../project/contact/model.mjs'
import {pieceContact} from '../project/motionfit/system.mjs'
import {sphereBoxGap} from '../grade/recheck/index.mjs'
import {segmentGap} from '../grade/recheck/fit/gap.mjs'

export const lanes=[
  ['手撑','#dfb779'],['落座','#83ddc8'],['碰物','#9ac3ee'],['碰布','#908bd0'],['施力','#faf9d6'],['需复核','#e98575'],
  ['演员涉水','#72cef5'],['物件入水','#408ed4'],['持有','#95debb'],['换手','#efe17a'],['抓空','#fc9187'],
  ['松手','#d9b7e8'],['关节偏移','#f4af76'],['受阻','#e88675'],['撞地冲量','#69c7c5'],['坐空','#ff917b'],
  ['帧间手物','#f6c770'],['帧间双手','#fda39b'],['帧间待查','#dfafd9'],['蒙皮相交','#ff9a77'],
  ['腿脚入盒','#f3b473']
]

export function forViewport(source){
  if(!source.systems?.environment)return source
  // Request visible surface samples only for this preview.
  return {...source,systems:{...source.systems,environment:{...source.systems.environment,fields:true}}}
}
export function gradeGap(project,actors,bodies){
  const id=project?.metadata?.grade?.id
  if(!id)return null
  const rig=project.systems.actors?.tracks?.[id]?.rig
  const joints=actors.find(a=>a.id===id)?.joints
  if(!rig||!joints)return null
  let worst=null
  for(const body of bodies){
    if(body.mode!=='dynamic'||body.shape.type!=='box'||body.ground)continue
    for(const side of ['Left','Right'])for(const [bone,label,radius] of [['Foot','脚跟',rig.heel],['Toes','脚尖',rig.toe]]){
      const point=joints[side+bone]
      if(!point||!(radius>0))continue
      const gap=sphereBoxGap(point,radius,{...body,size:body.shape.size})
      if(!worst||gap<worst.gap)worst={gap,label:(side==='Left'?'左':'右')+label,body:body.id}
    }
  }
  return worst
}
// Measure the authored leg envelope separately from the driven rigid bodies.
// Under load, a body can stop at the wall while the actor continues walking.
export function legGap(project,actors,bodies,contacts){
  const id=project?.metadata?.grade?.id
  if(!id)return null
  const rig=project.systems.actors?.tracks?.[id]?.rig
  const joints=actors.find(a=>a.id===id)?.joints
  if(!rig||!joints)return null
  let worst=null
  for(const side of ['Left','Right']){
    const shin=project.systems.rigid?.proxies?.find(p=>p.actor===id&&p.joint===side+'Shin')
    const [knee,heel,toe]=['Shin','Foot','Toes'].map(k=>joints[side+k])
    if(!heel)continue
    for(const body of bodies){
      if(body.mode!=='dynamic'||body.shape.type!=='box'||body.ground)continue
      for(const [a,b,r,s,part] of [[knee,heel,shin?.radius,shin?.radius,'小腿'],[heel,toe,rig.heel,rig.toe,'脚掌']]){
        if(!a||!b||!(r>0&&s>0))continue
        const gap=segmentGap(a,b,r,s,{...body,size:body.shape.size})
        const row={gap,body:body.id,label:(side==='Left'?'左':'右')+part}
        if(contacts&&gap<-.001&&(!contacts.has(part)||gap<contacts.get(part).gap))contacts.set(part,row)
        if(!worst||gap<worst.gap)worst=row
      }
    }
  }
  return worst
}
function reduceFrame({tick,actors,bodies,channels,events},problems,project){
  const figures=actors.filter(a=>{
    if(Object.keys(a.joints??{}).length||Object.values(a.hands??{}).some(h=>h?.palm))return true
    problems.add('缺少关节和手掌数据，未显示演员 '+a.id)
    return false
  }).map(({id,joints={},hands})=>({id,joints,hands}))
  const authored=new Map(project?.systems?.rigid?.bodies?.map(b=>[b.id,b]))
  const drive=project?.metadata?.surfaceDrive
  const hidden=new Set(drive?.shapes.map(s=>s.id))
  const rendered=renderBodies(bodies.filter(b=>!hidden.has(b.id)).map(b=>({...authored.get(b.id),...b})),problems)
  const hits=channels.actors?.flatMap(a=>a.contacts?.filter(c=>c.touching)??[])??[]
  const diag=channels.actors?.flatMap(a=>a.diagnostics??[])??[]
  const fabric=channels.cloth?.items??[]
  const fields=channels.environment?.surfaces??[]
  const dynamic=new Set([...rendered.filter(b=>b.mode==='dynamic').map(b=>b.id),...project?.dynamicIds??[]])
  const proxy=new Set(channels.rigid?.proxies?.map(b=>b.id))
  const impact=drive?pieceContact(project,{channels}):[]
  const contact=impact.length>0||channels.rigid?.contacts?.some(c=>[c.a,c.b].some(k=>dynamic.has(k))&&[c.a,c.b].some(k=>proxy.has(k)))
  const water=channels.environment?.contacts?.filter(c=>c.kind==='water')??[]
  const owners=[...channels.grasp?.owners??[]]
  const native=project?.native,approved=native?.active
  const clearance=animationGap(drive?{...native,proxies:project.systems.rigid.proxies}:native,actors,rendered)??gradeGap(project,actors,rendered)
  const overlap=clearance?.gap<-.001
  const overlaps=new Map()
  const leg=legGap(project,actors,rendered,overlaps)
  const cue=project?.systems?.scene?.scene?.interactions?.find(c=>native&&c.id===native.link)
  const handoff=cue?.kind==='handoff'&&tick===cue.tick
  const inHand=tick<(approved?.start??Infinity)
  if(native?.kind==='handoff'&&cue&&tick>=cue.start&&tick<cue.end&&inHand){
    const hand=!approved&&tick>=cue.tick?cue.receiver:cue.giver
    owners.push({actorId:hand.actor,side:hand.hand.toLowerCase()})
  }
  if(native?.kind==='wear'&&inHand&&tick>=native.wear.start&&tick<=native.wear.end)
    owners.push({actorId:project.title??'演员',side:null})
  const joints=channels.rigid?.joints??[]
  const event=type=>events.some(e=>e.type===type)
  const unsupported=project?.metadata?.seatPlan?.some(p=>tick>=p.start&&tick<=p.end&&
    !channels.actors?.find(a=>a.id===p.id)?.contacts?.some(c=>c.kind==='seat'&&c.touching))
  const flags=[hits.some(c=>c.kind==='hand'),hits.some(c=>c.kind==='seat'),!!contact,
    fabric.some(c=>c.metrics.hits.length>0),event('rigid.impulse'),
    diag.some(d=>d.type==='unreached'||d.type==='overlap')||!!channels.cloth?.limited||!!unsupported||
      !!channels.surfaces?.pairs||!!channels.surfaces?.handPairs||overlap,
    water.some(c=>c.actor),water.some(c=>c.body),!!owners.length,event('grasp.transfer')||handoff&&!approved,
    event('grasp.miss')||event('rigid.missed')||handoff&&!!approved,event('grasp.release')||event('rigid.released')||event('scene.detached'),
    joints.some(j=>Math.abs(j.value)>(j.unit==='rad'?.005:.002)),joints.some(j=>j.blocked?.length),
    event('scene.landed'),!!unsupported]
  const cloth=fabric.map(({id,kind,vertices,triangles,radius})=>({id,kind,vertices,triangles,radius}))
  const details=owners.map(o=>o.side==null?'持物中':(project?.metadata?.labels?.[o.actorId]||o.actorId)+(o.side==='right'?' 右手':' 左手'))
  if(impact.length)details.push('鞋服推动道具，冲量 '+impact.reduce((s,v)=>s+v.impulse,0).toFixed(3)+' 牛·秒')
  else if(native?.kind==='contact'&&contact)details.push('演员碰到道具')
  if(overlap)details.push(clearance.label+'碰撞球进入盒内 '+(-1000*clearance.gap).toFixed(2)+' 毫米')
  if(leg?.gap<-.001){
    flags[5]=flags[20]=true
    details.push('按动画骨点估算，'+[...overlaps.values()].map(r=>
      r.label+'进入盒内 '+(-1000*r.gap).toFixed(2)+' 毫米').join('，'))
  }
  if(native&&native.kind!=='contact'&&approved&&!inHand)details.push('已松手')
  if(channels.surfaces?.pairs)details.push('手与道具相交 '+channels.surfaces.pairs+' 对面')
  if(channels.surfaces?.handPairs)details.push('两手相交 '+channels.surfaces.handPairs+' 对面')
  if(unsupported)details.push('原定落座，当前没有座面支撑')
  for(const j of joints)details.push((project?.metadata?.labels?.[j.id]||j.id)+' '+(j.unit==='rad'?
    (j.value*180/Math.PI).toFixed(1)+'°':(j.value*100).toFixed(1)+' cm'))
  const meshes=project?.systems?.scene?.scene?.meshes
  const meshPoses=meshes?bodies.filter(b=>Object.hasOwn(meshes,b.geometry)).map(
    ({id,geometry,position,rotation,scale})=>({id,geometry,position,rotation,scale})):[]
  return {tick,actors:figures,bodies:rendered,fields,cloth,flags,details,meshPoses}
}

export function recorder(project,fps){
  const frames=[],problems=new Set(),start=performance.now()
  return {
    append(frame){
      if(frame.tick!==frames.length)throw Error('请按作品帧号连续采样')
      frames.push(reduceFrame(frame,problems,project))
    },
    result:()=>({frames,fps,ms:performance.now()-start,diagnostics:[...problems]})
  }
}
export function bake(timeline,report=()=>{},project){
  const capture=recorder(project,timeline.fps)
  try{
    for(let i=0;i<timeline.length;i++){
      capture.append(timeline.at(i))
      if(i%32===0)report(i+1)
    }
    return capture.result()
  }finally{timeline.dispose()}
}
