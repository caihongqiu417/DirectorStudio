// The workbench only mutates a new branch. All measurements are in world SI units.
import {reblock} from '../placement/index.mjs'
import {choices,choose} from '../project/model.mjs'
import {adjustWalk} from '../grade/edit.mjs'
import {drivePreview} from '../grade/drive/index.mjs'
import {feedbackPreview} from '../grade/feedback/index.mjs'
import {optionsFor} from '../grade/knee/index.mjs'
import {optionsFor as stepsFor} from '../grade/step/index.mjs'
import {optionsFor as stepFits} from '../grade/stepfit/index.mjs'
import {add,axisAngle,compose,rotate,sub} from '../../actors/math.mjs'
const check=(ok,why)=>{if(!ok)throw Error(why)}
const get=(list,id)=>list?.find(x=>x.id===id)
const shifted=(point,d)=>point.map((x,i)=>x+d[i])
const dynamic=b=>b.mode==='dynamic'&&!b.proxy
const free=c=>Array.isArray(c.vertices)&&!c.pins?.some(p=>p.actor!=null||p.body!=null)
const label=(take,id)=>Object.hasOwn(take.metadata?.labels??{},id)?take.metadata.labels[id]:id
function links(take,id){
  const tracks=take.systems.actors?.tracks??{}
  const used=new Set(tracks[id]?.contacts?.filter(c=>c.kind==='seat').map(c=>c.body))
  const shared=Object.entries(tracks).some(([who,t])=>who!==id&&t.contacts?.some(c=>used.has(c.body)))
  if(!used.size||shared||!take.frames.find(f=>get(f.actors,id))?.actors.find(a=>a.id===id).joints?.Pelvis)return []
  const groups=[...used].map(body=>get(take.metadata?.controls,body))
  return groups.every(c=>Array.isArray(c?.legs))?groups:[]
}
export function controls(take){
  if(take.native)return choices(take)
  const {rigid,cloth}=take.systems
  const performers=new Set(take.frames.flatMap(f=>f.actors?.map(a=>a.id)??[]))
  const mounted=new Set(rigid?.joints?.flatMap(j=>[j.parent,j.child])??[])
  const walk=take.metadata?.grade?.id
  const proxies=rigid?.proxies?.filter(p=>p.actor===walk)
  const shoes=walk&&take.metadata.levelWalk&&['Left','Right'].every(side=>['Foot','Shin'].every(
    joint=>proxies?.some(p=>p.joint===side+joint&&!p.shapes&&!p.shape)))
  const paired=walk&&!take.metadata.legAdjustment&&['Left','Right'].every(side=>
    proxies?.some(p=>p.joint===side+'Foot'&&p.shapes?.length>1&&p.shapes.every(s=>s.type==='sphere'))&&
    proxies.some(p=>p.joint===side+'Shin'&&p.end===side+'Foot'&&p.shapes?.[0].type==='capsule'))
  return [
    ...(take.metadata?.controls??[]).filter(c=>Array.isArray(c.legs)).map(c=>({
      action:'height',id:c.id,label:c.label??c.id,value:take.metadata[c.key]})),
    ...(rigid?.bodies??[]).filter(b=>dynamic(b)&&rigid.releaseBody!==b.id).flatMap(({id})=>[
      ...(!mounted.has(id)?[{action:'move',id,label:'挪动 · '+label(take,id)}]:[]),
      {action:'impulse',id,label:'这一帧推一下 · '+label(take,id)}]),
    ...(cloth?.items??[]).filter(free).map(({id})=>({action:'cloth',id,label:'挪动 · '+label(take,id)})),
    ...[...performers].filter(id=>!take.metadata?.grade||take.metadata.levelWalk)
      .map(id=>({action:'actor',id,label:'走位 · '+label(take,id),grade:!!take.metadata?.grade})),
    ...(take.metadata?.grade&&take.metadata.levelWalk?take.metadata.walkChoices??[]:[]).map(({label,note,value})=>
      ({action:'actor',id:take.metadata.grade.id,grade:true,label,note,value})),
    ...(shoes?[{action:'sole',id:walk,label:'贴坡 · 用脚掌推物',grade:true,
      note:'保持零偏移可按原路线试拍。也可调整走位，再用脚掌和小腿推物。门和箱子的运动可能改变。'}]:[]),
    ...(paired?[{action:'calf',id:walk,label:'贴坡 · 减少小腿穿插',
      note:'在原走位上让小腿更快跟上演员，保留每条腿的总力矩。箱子可能移动更远，请复看支撑脚和入水。'}]:[]),
    ...(take.metadata?.stepAdjustment?[]:optionsFor(take)),
    ...stepsFor(take),
    ...stepFits(take),
    ...[...performers].filter(id=>links(take,id).length).map(id=>({action:'linked',id,label:'带座具走位 · '+label(take,id)}))
  ]
}
const findPose=(t,id)=>{
  const objects=[get(t.bodies,id),get(t.systems.rigid?.bodies,id),get(t.systems.scene?.scene.bodies,id)].filter(Boolean)
  check(objects.length&&!objects.some(b=>b.track?.bake||b.track?.keys?.length)&&!t.frames.some(f=>get(f.bodies,id)),'物件由逐帧轨道驱动，请先调整轨道')
  return [...new Set(objects)]
}
function move(t,id,d,stretch=false){
  for(const b of findPose(t,id)){
    check(b.position,'缺少物件位置')
    b.position=shifted(b.position,d)
    for(const p of b.proxies??[]){
      if(!p.local&&p.position)p.position=shifted(p.position,d)
    }
    if(stretch){
      check(b.shape?.type==='box'&&b.shape.size&&Math.abs(b.rotation?.[3]??1)===1,'支柱需要竖直盒体')
      const size=b.shape.size[1]+2*d[1]
      check(size>.001,'支撑面太低')
      b.shape={...b.shape,size:[b.shape.size[0],size,b.shape.size[2]]}
      for(const p of b.proxies??[]){
        check(p.kind==='box'&&p.local?.every(v=>!v),'支柱碰撞体需要与盒体对齐')
        p.size=b.shape.size.slice()
      }
    }
  }
}
function updateScene(source,t){
  const scene=t.systems.scene
  if(!scene)return
  const previous=source.systems.scene.scene.revision
  if(scene.layer)check(scene.layer.base===previous,'标注与场景版本不一致')
  t.metadata??={}
  t.metadata.sceneBase??=previous
  scene.scene.revision=JSON.stringify([t.metadata.sceneBase,
    scene.scene.bodies.map(b=>[b.id,b.position,b.rotation,b.shape?.size])])
  if(scene.layer)scene.layer.base=scene.scene.revision
}
function followActor(source,id,offset,yaw){
  const groups=links(source,id)
  check(groups.length,'没有找到该演员单独使用的座具')
  check(offset[1]===0,'座具需要落地，请仅沿 X、Z 移动')
  const t=structuredClone(source)
  const origin=get(t.frames.find(f=>get(f.actors,id)).actors,id).joints.Pelvis
  const turn=axisAngle([0,1,0],yaw)
  const point=p=>add(add(origin,offset),rotate(turn,sub(p,origin)))
  const orient=q=>compose(turn,q??[0,0,0,1])
  const poses=new Set()
  for(const body of new Set(groups.flatMap(c=>[c.id,...c.legs]))){
    const rigid=get(t.systems.rigid?.bodies,body)
    check(!rigid||['fixed','static'].includes(rigid.mode),'只能移动没有机械驱动的静态座具')
    check(!t.systems.rigid?.joints?.some(j=>j.parent===body||j.child===body),'座具连接了关节，需要成组调整')
    for(const p of findPose(t,body))poses.add(p)
    const support=get(t.systems.actors.surfaces,body)
    if(support)poses.add(support)
  }
  for(const p of poses){
    p.position=point(p.position)
    p.rotation=orient(p.rotation)
    for(const proxy of p.proxies??[])if(!proxy.local&&proxy.position){
      proxy.position=point(proxy.position)
      proxy.rotation=orient(proxy.rotation)
    }
  }
  updateScene(source,t)
  return t
}
export function edited(source,{action,id,value,tick,yaw=0,index},diagnostic=()=>{}){
  if(source.native)return choose(source,{action,id,value,index})
  if(action==='calf'){
    check(controls(source).some(c=>c.action===action&&c.id===id),'请先确认脚掌试拍')
    const {project,diagnostics}=feedbackPreview(source,{id})
    project.metadata.legAdjustment={id,diagnostics}
    diagnostic('按原走位重算，刚体频率 '+project.systems.rigid.hz+' Hz。')
    return project
  }
  if(action==='sole'){
    check(controls(source).some(c=>c.action===action&&c.id===id),'当前镜头不能再绑定脚掌')
    check(Array.isArray(value)&&value.length===3&&value.every(Number.isFinite)&&Number.isFinite(yaw),'请检查走位与转身')
    const route=yaw||value.some(v=>v!==0)?edited(source,{action:'actor',id,value,yaw}):source
    const hz=Math.max(8*source.fps,source.systems.rigid.hz??120)
    const {project}=drivePreview(route,{id,hz})
    diagnostic('请复看脚掌、小腿和道具，刚体频率 '+hz+' Hz。')
    return project
  }
  if(source.metadata?.grade&&action==='actor'){
    const next=adjustWalk(source,{id,value,yaw})
    delete next.metadata.kneeAdjustment
    delete next.metadata.stepAdjustment
    delete next.metadata.walkChoices
    return next
  }
  if(action==='actor'||action==='linked'){
    const input=action==='linked'?followActor(source,id,value,yaw):source
    const {project,diagnostics}=reblock(input,{id,offset:value,yaw})
    const seats=source.systems.actors?.tracks?.[id]?.contacts?.filter(c=>c.kind==='seat')??[]
    if(seats.length&&!project.metadata?.seatPlan?.some(p=>p.id===id)){
      project.metadata??={}
      project.metadata.seatPlan??=[]
      for(const {start,end} of seats)project.metadata.seatPlan.push({id,start,end})
    }
    for(const message of diagnostics)diagnostic(message)
    return project
  }
  const t=structuredClone(source)
  const c=controls(t).find(c=>c.action===action&&c.id===id)
  check(c,'此物件不支持这项改动')
  // Keep any approved motion, but never display the old box trajectory's
  // measurements after a force, obstacle or cloth change.
  if(t.metadata?.kneeAdjustment)delete t.metadata.kneeAdjustment
  if(t.metadata?.stepAdjustment)delete t.metadata.stepAdjustment
  if(action==='height'){
    const {legs,key}=get(t.metadata.controls,id)
    check(Object.hasOwn(t.metadata,key)&&Number.isFinite(c.value)&&Number.isFinite(value)&&value>0,'请输入有效高度')
    const dy=value-c.value
    move(t,id,[0,dy,0])
    for(const leg of legs)move(t,leg,[0,dy/2,0],true)
    t.metadata[key]=value
  }else{
    check(Array.isArray(value)&&value.length===3&&value.every(Number.isFinite),'请填写三个数值')
    if(action==='impulse'){
      check(Number.isSafeInteger(tick)&&tick>=0&&tick<t.frames.length,'帧号超出镜头')
      const frame=t.frames[tick]
      ;(frame.events??=[]).push({type:'rigid.impulse',body:id,impulse:value.slice()})
    }else if(action==='move')move(t,id,value)
    else{
      const item=get(t.systems.cloth.items,id)
      item.vertices=item.vertices.map(p=>shifted(p,value))
      for(const p of item.pins??[])if(p.position)p.position=shifted(p.position,value)
      const key=t.metadata?.clothZ?.[id]
      if(key&&Object.hasOwn(t.metadata,key)&&Number.isFinite(t.metadata[key]))t.metadata[key]+=value[2]
    }
  }
  // Scene bindings have no persistent cache outside this take. Key snapshots to
  // source positions too when changing a cloned placement, preserving layer edits.
  if(action==='move'||action==='height')updateScene(source,t)
  return t
}
