// The player has already solved the new native controls. The editor can
// compare only exact, approved captures. Keep the release velocity authored.
const check=(ok,why)=>{if(!ok)throw Error(why)}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)

export function option(n){
  const a=n.angle,p=n.active
  if(!a?.source||!p||p.performance||p.angle||p.landing!=='convex@1'||p.link!==a.edit?.cueId||
    p.id!==a.edit.propId||a.source!==n.review?.copy||p.start!==a.held?.length)return []
  return [{action:'angle',id:n.id,label:'换持物角度，让递出者少弯手腕',
    note:'改变展示方向，接收者可能更弯腕。松手和落地沿用普通版。看过退手和构图再确认。'+
      (n.ease?.clip?.copy===a.copy?'确认角度后可再试松指。':'与手臂轨道二选一。')}]
}

export function change(take){
  const n=take.native
  check(option(n).length,'请从实采的落地版试拍持物角度')
  const a=n.angle,p=n.active
  check(a.clear&&a.fps===take.fps&&a.metrics.length===take.frames.length&&
    a.sweep.copy===a.copy&&p.start>=2,'请重新核对实采动作和落地轨迹')
  take.systems.rigid.referenceRelease=[p.start-2,p.start-1].map(tick=>{
    const body=take.frames[tick].bodies.find(b=>b.id===n.id)
    check(body,'缺少原版松手姿态')
    return {tick,id:body.id,position:body.position,rotation:body.rotation}
  })
  take.frames=structuredClone(take.frames)
  for(const [tick,r] of a.held.entries()){
    const frame=take.frames[tick],b=frame.bodies.find(b=>b.id===n.id)
    check(b&&r.tick===tick&&same(frame.actors.map(a=>a.id),r.actors.map(a=>a.id)),'演员或道具已改变')
    b.position=r.position
    b.rotation=r.rotation
    frame.actors=r.actors
  }
  p.angle=a.edit
  n.review=a.sweep
  return take
}

export function review(take,cache){
  const a=take.native?.angle
  if(!take.native?.active?.angle)return
  const mm=x=>x.toFixed(2)
  const {exchange,metrics}=a
  const worst=metrics.reduce((p,q)=>q.shift>p.shift?q:p)
  const receiver=metrics.reduce((p,q)=>q.receive>p.receive?q:p)
  cache.angle={copy:a.copy,exchange,receiver:receiver.tick,peak:worst.tick,
    note:'持物角度试拍 · 第 '+exchange+' 帧转动 '+mm(metrics[exchange].turn)+'°，道具最大偏移 '+
      mm(worst.shift)+' 毫米（第 '+worst.tick+' 帧）。第 '+receiver.tick+' 帧接收腕弯 '+
      mm(receiver.oldReceive)+'° → '+mm(receiver.receive)+'°。'+
      (take.native.active.performance?'松手后缓缓放开手指。':'保留普通版松手。')}
  for(const {tick,oldGive,give,oldReceive,receive,shift,turn} of metrics.slice(0,a.held.length)){
    cache.frames[tick].details.push('递出腕弯 '+mm(oldGive)+'° → '+mm(give)+'°，接收腕弯 '+
      mm(oldReceive)+'° → '+mm(receive)+'°，道具偏移 '+mm(shift)+' 毫米，转动 '+mm(turn)+'°')
  }
}

export function verifyCache(source,cache){
  const {angle:a,id,active,review}=source.native
  const layer=source.native.ease
  check(cache.angle?.copy===a.copy&&same(active.angle,a.edit)&&same(review,a.sweep)&&
    (!active.performance||layer?.track===active.performance&&layer.clip.copy===a.copy)&&
    a.clear&&a.held.length===active.start,'请重新核对持物角度')
  for(const r of a.held){
    const f=cache.frames[r.tick],original=source.frames[r.tick]
    const pose=f?.meshPoses.find(p=>p.id===id)
    const body=original?.bodies?.find(p=>p.id===id)
    check(body&&pose&&same(pose.position,r.position)&&same(body.position,r.position)&&
      same(body.rotation,r.rotation)&&same(original.actors,r.actors)&&f.actors.length===r.actors.length&&
      f.actors.every((actor,k)=>actor.id===r.actors[k].id&&same(actor.joints,r.actors[k].joints)&&same(actor.hands,r.actors[k].hands))&&
      Math.hypot(...pose.rotation.map((x,k)=>x-r.rotation[k]))<1e-5,'持物角度、手部或预览已变化')
  }
}
