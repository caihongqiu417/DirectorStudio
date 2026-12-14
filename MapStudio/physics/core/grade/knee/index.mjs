// A reversible editor command. Re-fit only the knee path, then re-run every
// frame of physics. The displayed result and saved project use the same path.
import {dist} from '../../../actors/math.mjs'
import {extract,planPlacement,motionCandidate} from '../placement/index.mjs'
import {segmentGap} from '../recheck/fit/gap.mjs'

const sides=['Left','Right']
const deep=gap=>Math.max(0,-gap*1000)
const maximum=rows=>rows.reduce((best,p)=>p.depth>best.depth?p:best)
const includes=(c,id)=>c.a===id||c.b===id

export function optionsFor(take){
  const meta=take.metadata,id=meta?.grade?.id,r=take.systems?.rigid
  if(!id||meta.legAdjustment?.id!==id||meta.kneeAdjustment||!meta.levelWalk||!r?.bodies)return []
  const bound=new Set(r.joints?.flatMap(c=>[c.parent,c.child]))
  const specs=r.proxies?.filter(p=>p.actor===id)??[]
  const rig=take.systems.actors?.tracks?.[id]?.rig
  if(!rig||!sides.every(side=>specs.some(p=>p.joint===side+'Shin'&&p.end===side+'Foot'&&p.radius>0)&&
    specs.some(p=>p.joint===side+'Foot')))return []
  const bodies=take.systems.scene?.scene?.bodies??[]
  return r.bodies.filter(b=>b.mode==='dynamic'&&!bound.has(b.id)&&!b.ground&&
    (b.shapes?.length===1?b.shapes[0]:b.shape)?.type==='box'&&
    bodies.some(s=>s.id===b.id&&s.proxies?.length===1&&s.proxies[0].kind==='box'))
    .map(b=>({action:'knee',id,boxId:b.id,label:'贴坡 · 调整膝盖避开'+(meta.labels?.[b.id]||'箱体'),
      note:'固定髋和脚，试两种膝盖调整量。每次重算推物、水面和布料。请检查脚掌、支撑和箱子的位置。'}))
}

function measure(take,open,opts,report,observe){
  const samples=[],shins=[],soles=[],rows=[]
  const {id,boxId,radii}=opts
  const rig=take.systems.actors.tracks[id].rig
  const proxies=take.systems.rigid.proxies.filter(p=>p.actor===id)
  const timeline=open(take)
  try{
    for(let tick=0;tick<timeline.length;tick++){
      if(tick%24===0)report(tick)
      const f=timeline.at(tick),sample=extract(f,opts)
      observe?.(take,f)
      samples.push(sample)
      const actor=f.actors.find(a=>a.id===id)
      const {rigid,environment,cloth}=f.channels
      const heels={}
      for(const side of sides){
        const {knee,ankle}=sample.legs[side],radius=radii[side]
        const toe=actor.joints[side+'Toes']
        const foot=rigid.proxies.find(p=>p.actor===id&&p.joint===side+'Foot')
        heels[side]=[foot.position[0],foot.position[2]]
        shins.push({side,tick,depth:deep(segmentGap(knee,ankle,radius,radius,sample.box))})
        soles.push({side,tick,depth:deep(segmentGap(ankle,toe,rig.heel,rig.toe,sample.box))})
      }
      const contact=rigid.contacts.some(c=>includes(c,boxId)&&c.impulse>1e-7&&
        proxies.some(p=>includes(c,p.id)))
      const other=JSON.stringify([rigid.joints?.map(j=>j.value),cloth?.items?.map(c=>c.vertices),
        !!environment?.contacts?.some(c=>c.actor===id&&c.kind==='water')])
      rows.push({heels,contact,other})
    }
  }finally{timeline.dispose()}
  let drift=0
  for(const {start,end,side} of take.metadata.grade.supports??[]){
    const [x,z]=rows[start].heels[side]
    for(let i=start+1;i<=end;i++){
      const [u,v]=rows[i].heels[side]
      drift=Math.max(drift,1000*Math.hypot(x-u,z-v))
    }
  }
  return {samples,rows,stats:{shin:maximum(shins),sole:maximum(soles),drift,hit:rows.some(r=>r.contact)}}
}

export function judge(prior,next,pathMm,otherChanged){
  const rejected=[]
  if(next.shin.depth>=prior.shin.depth-1e-6)rejected.push('小腿穿入没有减轻')
  if(next.sole.depth>prior.sole.depth+3)rejected.push('脚掌穿入增加超过 3 毫米')
  if(next.drift>prior.drift+1)rejected.push('支撑时脚跟漂移增加超过 1 毫米')
  if(pathMm>100)rejected.push('物件偏离原路径超过 10 厘米')
  if(next.hit!==prior.hit)rejected.push('碰物状态改变')
  if(otherChanged)rejected.push('关节、布料或演员涉水发生变化')
  return rejected
}

export function tryKnee(source,{id,boxId},open,report=()=>{},observe){
  if(!optionsFor(source).some(c=>c.id===id&&c.boxId===boxId))throw Error('请先确认贴坡小腿试拍，并选择可移动箱体')
  const rig=source.systems.rigid
  const radii=Object.fromEntries(sides.map(side=>[side,rig.proxies.find(p=>p.actor===id&&p.joint===side+'Shin').radius]))
  const opts={id,boxId,radii,fps:source.fps}
  const prior=measure(source,open,opts,t=>report(1,t))
  const before=prior.stats
  if(!before.shin.depth)return {note:'这段走位中小腿没有进入箱体，保留当前镜头。',before}
  const layer=planPlacement(prior.samples,opts)
  const attempts=[]
  let best
  for(const [pass,strength] of [1,.5].entries()){
    const project=motionCandidate(source,layer,strength)
    const next=measure(project,open,opts,t=>report(pass+2,t),observe)
    const pathMm=next.samples.reduce((m,s,t)=>Math.max(m,1000*dist(s.box.position,prior.samples[t].box.position)),0)
    const otherChanged=next.rows.some((r,t)=>r.other!==prior.rows[t].other)
    const rejected=judge(before,next.stats,pathMm,otherChanged)
    attempts.push({strength,...next.stats,pathMm,rejected})
    if(!rejected.length&&(!best||best.after.shin.depth>next.stats.shin.depth))
      best={project,strength,after:next.stats,pathMm}
  }
  if(!best)return {note:'两种调整均未通过复核，保留当前镜头。'+[...new Set(attempts.flatMap(a=>a.rejected))].join('。'),before,attempts}
  const {project,strength,after,pathMm}=best
  project.metadata.kneeAdjustment={id,boxId,before,strength,after,pathMm,attempts}
  return {project,note:'本次采用 '+strength*100+'% 调整，箱体与原轨最大偏差 '+pathMm.toFixed(1)+' 毫米。'}
}
