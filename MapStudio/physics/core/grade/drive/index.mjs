// Compile a rigid shoe from a world-space actor track, using one existing
// foot body and one calf body per side. No simulated or authored pose edits.
import {inv,rotate,sub,dist,mul,len} from '../../../actors/math.mjs'

const check=(ok,message)=>{if(!ok)throw Error(message)}
const positive=n=>Number.isFinite(n)&&n>0
const valid=v=>v?.length===3&&v.every(Number.isFinite)
const budget=p=>[p.mass??1.5,p.maxForce??300,p.maxTorque??20]
const existing=(list,key,side)=>{
  const records=list.filter(p=>p.joint===side+key)
  check(records.length===1,'需要一个对应的碰撞体 '+side+key)
  const p=records[0]
  check(!p.shapes&&!p.shape&&!p.offset&&!p.halfHeight&&positive(p.radius)&&budget(p).every(positive),
    '该碰撞体已有定制形状或参数无效，请保留原版')
  return p
}

export function drivePreview(source,{id,spacing=.02,recoveryRate=90,friction=.15,hz}={}){
  check(source?.format==='cine/take@1'&&source.frames?.length&&id&&source.systems?.rigid?.proxies?.length,
    '请提供有演员、关节和刚体配置的完整镜头')
  check(positive(spacing)&&positive(recoveryRate)&&Number.isFinite(friction)&&friction>=0,'请检查球间距、恢复率和摩擦系数')
  const project=structuredClone(source)
  if(hz!==undefined){
    check(positive(hz)&&hz>=source.fps&&hz<=240*source.fps,'刚体频率超出后端允许的范围')
    project.systems.rigid.hz=hz
  }
  const track=project.systems.actors?.tracks?.[id]
  const rig=track?.rig
  check(positive(rig?.heel)&&positive(rig?.toe)&&rig.heel>=rig.toe,'需要有效的脚跟与脚尖半径')
  check(!track.contacts?.length&&project.systems.actors.floor==null,
    '请先解完脚部贴地和支撑，再由已确认的世界骨架拟合鞋底')
  const proxies=project.systems.rigid.proxies.filter(p=>p.actor===id)
  const actors=source.frames.map(f=>f.actors?.find(a=>a.id===id))
  const diagnostics=[]
  for(const side of ['Left','Right']){
    const foot=existing(proxies,'Foot',side),shin=existing(proxies,'Shin',side)
    check(!foot.end&&shin.end===foot.joint&&Math.abs(foot.radius-rig.heel)<1e-7,
      '需要小腿胶囊与同一演员的脚跟球')
    let local,leg,drift=0
    for(const a of actors){
      const ankle=a?.joints?.[foot.joint],toe=a?.joints?.[side+'Toes'],knee=a?.joints?.[shin.joint]
      const q=a?.rotations?.[foot.joint]
      check([ankle,toe,knee].every(valid)&&q?.length===4&&q.every(Number.isFinite)&&Math.abs(Math.hypot(...q)-1)<1e-6,
        '需要连续世界骨点与脚部单位四元数')
      const axis=rotate(inv(q),sub(toe,ankle))
      local??=axis
      leg??=dist(knee,ankle)
      drift=Math.max(drift,dist(axis,local),Math.abs(leg-dist(knee,ankle)))
    }
    check(drift<.0001&&len(local)>1e-5&&leg>1e-5,'骨长或脚掌局部方向不固定，不能绑定刚性鞋底')
    // Adjacent balls overlap even at the narrower toe. Their individual
    // masses sum to the original body mass inside the shared rigid backend.
    const count=Math.ceil(len(local)/Math.min(spacing,rig.toe))+1
    check(count<=32,'脚掌采样过密，请复核单位与间距')
    foot.shapes=Array.from({length:count},(_,i)=>{
      const f=i/(count-1)
      return {type:'sphere',radius:rig.heel+(rig.toe-rig.heel)*f,offset:mul(local,f)}
    })
    foot.shapes[0].friction=foot.friction??.6
    // The local capsule runs along +Y from the knee toward the heel.
    // Pull its distal cap back so it does not become a second shoe.
    const trim=Math.max(0,2*(shin.radius-rig.heel))
    check(trim<.2*leg,'小腿半径与脚跟尺寸不相容')
    shin.halfHeight=(leg-trim)/2
    shin.shapes=[{type:'capsule',radius:shin.radius,halfHeight:shin.halfHeight,offset:[0,-trim/2,0]}]
    for(const p of [foot,shin])Object.assign(p,{recoveryRate,friction})
    diagnostics.push({side,foot:foot.id,shin:shin.id,count,spacing:len(local)/(count-1),local,
      leg,trim,drift,footBudget:budget(foot),shinBudget:budget(shin)})
  }
  return {project,diagnostics}
}
