// 对齐星织 project@1 的 actionDuration（秒）。旧目录可只有起势和收势。
function actionDuration({id,release,recovery,animation,action,count=1,interval=0,spin,duration}){
  let seconds
  if(animation!==undefined){
    const {start,end,speed}=animation??{}
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>600||
      !Number.isFinite(speed)||speed<.25||speed>3)
      throw Error('技能 '+id+' 的动作裁切区间或播放速度无效')
    seconds=Math.max(release,(end-start)/speed)
  }else{
    if(!Number.isInteger(count)||count<1||count>32||!Number.isFinite(interval)||interval<0||interval>1)
      throw Error('技能 '+id+' 的连发数量或间隔无效')
    const spinning=action==='sweep'&&spin!==undefined
    if(spinning&&(!Number.isFinite(spin)||spin<.1||spin>5||!Number.isFinite(duration)||duration<.2||duration>12))
      throw Error('技能 '+id+' 的转速或持续时间无效')
    // 保持与星织相同的求和顺序，避免在帧边界出现舍入差异。
    const hold=spinning?duration:['cast','gather'].includes(action)?(count-1)*interval:0
    seconds=release+hold+recovery
  }
  if(seconds>15)throw Error('技能 '+id+' 的动作超过 15 秒，请缩短动作或调整连发间隔')
  return seconds
}

// 只读取排演需要的字段。接触测试、轨迹和状态仍由项目自己的技能运行时负责。
export function skillCatalog(doc){
  if(doc?.format!=='skillstudio/project@1'||!Array.isArray(doc.skills)||!doc.skills.length||doc.skills.length>16)
    throw Error('请选择包含技能的 .skillproject 工程')
  const seen=new Set(['speak','listen','approach','retreat','react','guard','skill'])
  const times=[]
  const library=doc.skills.map(skill=>{
    const {id,name,color,release,recovery}=skill??{}
    if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(id)||seen.has(id)||
      typeof name!=='string'||!name.trim()||name.length>42||!/^#[0-9a-f]{6}$/i.test(color)||
      !Number.isFinite(release)||release<.25||release>2.5||!Number.isFinite(recovery)||recovery<.25||recovery>2)
      throw Error('技能编号重复，或名称、颜色、起势与收势参数不合法')
    seen.add(id)
    times.push([id,actionDuration(skill)])
    return {id,name,color,release,recovery}
  })
  return {library,skills:library.map(s=>s.id),skillSeconds:Object.fromEntries(times)}
}

// 保留现有镜头和指定动作引用的旧编号。重拍前只合并目录，不改写原作品。
export function mergeSkillCatalog(take,catalog){
  const skills=[...new Set([...catalog.skills,...(take.skills??[])])]
  if(skills.length>32)throw Error('合并后超过 32 个技能，请减少导入数量')
  const library=[...catalog.library,...(take.library??[]).filter(s=>!catalog.skills.includes(s.id))]
  return {skills,library,skillSeconds:{...take.skillSeconds,...catalog.skillSeconds}}
}
