import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {fixture,sha} from './capture.mjs'
import {planSupport,confirmPreview,composeWorld} from './index.mjs'

const sub=(a,b)=>a.map((x,i)=>x-b[i])
const norm=v=>Math.hypot(...v)
const mm=(a,b)=>norm(sub(a,b))*1000
const horizontal=(a,b)=>Math.hypot(a[0]-b[0],a[2]-b[2])*1000
const angle=(a,b)=>Math.acos(Math.min(1,Math.max(-1,a.reduce((s,x,i)=>s+x*b[i],0)/norm(a)/norm(b))))*180/Math.PI
const turn=(a,b)=>2*Math.min(angle(a,b),angle(a,b.map(x=>-x)))
const inverse=([x,y,z,w])=>[-x,-y,-z,w]
const peak=(rows,key)=>rows.reduce((m,r)=>!m||r[key]>m.value?{tick:r.tick,value:r[key]}:m,null)
const motion=(f,t,fps)=>({
  speedMmS:mm(f(t),f(t-1))*fps,
  accelerationMS2:norm(sub(sub(f(t),f(t-1)),sub(f(t-1),f(t-2))))*fps*fps
})
const title=s=>s[0].toUpperCase()+s.slice(1)
const actorAt=(clip,actor,t)=>clip.frames[Math.max(0,t)].actors.find(a=>a.id===actor)

export function measure(root,id) {
  const {input,side:receiving,ordinary,audit,binding,edited}=fixture(root,id)
  const {reference,edited:source,actor,interval}=input
  const [first,last]=interval, {fps,duration}=source
  const other=receiving==='left'?'right':'left'
  const args={
    hand:{mode:'hand',side:other}, foot:{mode:'foot',side:receiving},
    support:{mode:'foot',side:other}, follow:{mode:'follow',side:other}
  }
  const plans={}, clips={ordinary,reference,edited:source}
  for (const [key,mode] of Object.entries(args)) {
    const x={...input,...mode}
    plans[key]=planSupport(x)
    clips[key]=confirmPreview(x,plans[key],'preview')
  }
  const s=title(other),l=title(receiving)
  const at=(key,t)=>actorAt(clips[key],actor,t)
  const joint=(key,t,k)=>at(key,t).joints[k]
  const wrist=key=>t=>joint(key,t,s+'Hand')
  const palm=key=>t=>at(key,t).hands[other].palm
  const foot=key=>t=>joint(key,t,l+'Foot')
  const stance=key=>t=>joint(key,t,s+'Foot')
  const p0=palm('reference')(first)
  const rejected=planSupport({...input,...args.hand,anchor:p0})
  // 短暂扶点只作反事实检验。片中不存在这个扶点，不可当作碰撞结果。
  const short={...input,...args.hand,anchor:p0,interval:plans.foot.spans[0],fade:2}
  const anchorPlan=planSupport(short)
  confirmPreview(short,anchorPlan,'preview')
  const lockRows=anchorPlan.frames.filter(r=>r.weight===1).map(r=>({
    tick:r.tick,originalMm:mm(r.original,p0),editedMm:mm(r.actual,p0),fixedMm:mm(r.solved,p0)
  }))
  const rotation=(t,name)=>{
    const base=edited.rotations[Math.max(t,0)][actor][s+name]
    const delta=plans.hand.frames[Math.max(t,0)].patch?.rotations[s+name]
    return delta?composeWorld(delta,base):base
  }
  const relative=t=>composeWorld(inverse(rotation(t,'Forearm')),rotation(t,'Hand'))
  const stats=Array.from({length:duration},(_,tick)=>{
    const t=tick
    const get=(version)=>audit.rows[t][version].find(h=>h.actor===actor && h.side===s)
    const sample=get('after')
    const base=at('edited',t).joints
    const elbow=joint('hand',t,s+'Forearm')
    const arm=base[s+'UpperArm'], a=base[s+'Forearm']
    const hold=plans.foot.spans.some(([lo,hi])=>t>=lo && t<=hi)
    const step=key=>mm(wrist(key)(t),wrist(key)(t-1))
    const travel=key=>horizontal(foot(key)(t),foot(key)(first))
    const toe=key=>joint(key,t,l+'Toes')
    const delta=(point,key)=>r=>sub(point(key)(r),point('reference')(r))
    return {tick,hold,footWeight:plans.foot.frames[t].weight,
      ordinaryStepMm:step('ordinary'),referenceStepMm:step('reference'),editedStepMm:step('edited'),solvedStepMm:step('hand'),
      originalWalkMm:travel('ordinary'),referenceWalkMm:travel('reference'),editedWalkMm:travel('edited'),solvedWalkMm:travel('foot'),
      ordinaryWristMm:mm(wrist('ordinary')(t),wrist('reference')(t)),
      wristMm:mm(wrist('edited')(t),wrist('reference')(t)),solvedWristMm:mm(wrist('hand')(t),wrist('reference')(t)),
      palmMm:mm(palm('edited')(t),palm('reference')(t)),solvedPalmMm:mm(palm('hand')(t),palm('reference')(t)),
      fixedPalmMm:mm(palm('reference')(t),p0),
      shoulderDeg:plans.hand.frames[t].patch?.shoulderDeg??0,
      shortMm:Math.max(0,mm(arm,wrist('reference')(t))-mm(arm,a)-mm(a,wrist('edited')(t))),
      beforeBend:sample.bend,afterBend:angle(sub(wrist('hand')(t),elbow),sub(joint('hand',t,s+'Middle1'),wrist('hand')(t))),
      beforeWorld:sample.world??0,afterWorld:turn(rotation(t-1,'Hand'),rotation(t,'Hand')),
      beforeRelative:sample.relative??0,afterRelative:turn(relative(t-1),relative(t)),
      beforeSkinMm:get('before').skinMm,editedSkinMm:sample.skinMm,editedPadMm:sample.padMm,
      frontMm:mm(foot('edited')(t),foot('reference')(t)),solvedFrontMm:mm(foot('foot')(t),foot('reference')(t)),
      toeMm:mm(toe('edited'),toe('reference')),solvedToeMm:mm(toe('foot'),toe('reference')),
      heightAboveRestMm:(toe('reference')[1]-joint('reference',first,l+'Toes')[1])*1000,
      horizontalMm:horizontal(foot('edited')(t),foot('reference')(t)),
      solvedHorizontalMm:horizontal(foot('foot')(t),foot('reference')(t)),
      rearMm:mm(stance('edited')(t),stance('reference')(t)),
      pelvisMm:mm(base.Pelvis,joint('reference',t,'Pelvis')),
      palmMotion:Object.fromEntries(['ordinary','reference','edited','hand'].map(k=>[k,motion(palm(k),t,fps)])),
      footMotion:Object.fromEntries(['ordinary','reference','edited','foot'].map(k=>[k,motion(foot(k),t,fps)])),
      extraMotion:Object.fromEntries([['palm',palm,'edited'],['heldPalm',palm,'hand'],['foot',foot,'edited'],['heldFoot',foot,'foot']].map(
        ([key,point,clip])=>[key,motion(delta(point,clip),t,fps)]))}
  })
  const section=stats.slice(first,last+1)
  const maximum=Object.fromEntries(Object.keys(section[0]).filter(k=>k!=='tick' && typeof section[0][k]==='number').map(k=>[k,peak(section,k)]))
  const planted=section.filter(r=>r.hold)
  const settled=Object.fromEntries(['horizontalMm','solvedHorizontalMm','toeMm','solvedToeMm'].map(k=>[k,peak(planted,k)]))
  const inertial={}
  for(const key of ['extraMotion','footMotion','palmMotion']) {
    inertial[key]={}
    for(const point of Object.keys(section[0][key])) {
      const rows=stats.slice(first,last+3).map(r=>({tick:r.tick,...r[key][point]}))
      inertial[key][point]={speed:peak(rows,'speedMmS'),acceleration:peak(rows,'accelerationMS2')}
    }
  }
  const report={binding,fps,duration,spans:plans.foot.spans,plantedSupport:plans.support.spans,
    maximum,settled,inertial,rejected:{anchor:p0,issues:rejected.issues},
    assumedAnchor:{anchor:p0,interval:short.interval,fade:short.fade,lockRows,measuredSurface:false},
    previewOnly:true}
  return {plans,clips,report,stats,inputs:args}
}

function write(root) {
  const area=join(root,'support')
  mkdirSync(area,{recursive:true})
  const out=mkdtempSync(join(area,'trial-'))
  const put=(file,data)=>{
    const encoded=JSON.stringify(data)
    writeFileSync(join(out,file),encoded,{flag:'wx'})
    return sha(encoded)
  }
  for(const id of [0,1]) {
    const {plans,clips,report,stats}=measure(root,id)
    report.files={}
    for (const [key,plan] of Object.entries(plans)) report.files[key]=put(id+'.'+key+'.json',plan)
    report.files.rows=put(id+'.rows.json',stats)
    const {actor}=report.binding
    const points={}
    for(const key of ['ordinary','reference','edited','hand','foot']) {
      points[key]=clips[key].frames.map((row,t)=>{
        const a=actorAt(clips[key],actor,t)
        return {actor:a.joints,palm:a.hands[plans.hand.side].palm,
          partner:row.actors.find(b=>b.id!==actor).joints}
      })
    }
    report.files.points=put(id+'.points.json',points)
    put(id+'.report.json',report)
    console.log(id,report.spans,'最大掌心位置差和站脚差，毫米',report.maximum.palmMm,report.settled.horizontalMm)
  }
  console.log(out)
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(!process.argv[2]) throw Error('请提供实测 project 根目录')
  write(process.argv[2])
}
