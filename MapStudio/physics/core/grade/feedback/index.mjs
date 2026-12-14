// A trial for the existing paired foot compound and calf capsule. Does not
// add bodies, change sampled motion, or transfer a visual pose to physics.
const check=(ok,message)=>{if(!ok)throw Error(message)}

export function feedbackPreview(source,{id,shinShare=.70,shinRate=300}={}){
  check(source?.format==='cine/take@1'&&source.frames?.length&&id,'需要演员和可编辑镜头')
  check(Number.isFinite(shinShare)&&shinShare>0&&shinShare<1&&Number.isFinite(shinRate)&&shinRate>0,
    '检查同腿力矩份额和恢复率')
  const project=structuredClone(source)
  const cfg=project.systems?.rigid
  check(cfg?.proxies&&Number.isFinite(cfg.hz)&&cfg.hz>0,'需要已有的刚体步长和代理')
  const proxies=cfg.proxies.filter(p=>p.actor===id)
  const diagnostics=[]
  for(const side of ['Left','Right']){
    const get=key=>{
      const entries=proxies.filter(p=>p.joint===side+key)
      check(entries.length===1,'缺少唯一的腿脚驱动体 '+side+key)
      return entries[0]
    }
    const shin=get('Shin'),foot=get('Foot')
    check(shin.end===foot.joint&&shin.shapes?.length===1&&shin.shapes[0].type==='capsule'&&
      !foot.end&&foot.shapes?.length>1&&foot.shapes.every(p=>p.type==='sphere'),
      '请先对已贴坡的动作应用复合脚掌和小腿配置')
    const before=[shin.maxTorque??20,foot.maxTorque??20]
    check(before.every(v=>Number.isFinite(v)&&v>0),'原始力矩上限无效')
    const total=before[0]+before[1]
    check(Number.isFinite(total)&&total*shinShare>0&&total*shinShare<total,'力矩不能按此比例分配')
    const previousRate=shin.recoveryRate??9
    shin.maxTorque=total*shinShare
    foot.maxTorque=total-shin.maxTorque
    shin.recoveryRate=shinRate
    diagnostics.push({side,before,after:[shin.maxTorque,foot.maxTorque],previousRate,shinRate})
  }
  return {project,diagnostics}
}
