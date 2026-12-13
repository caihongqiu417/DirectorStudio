import {Euler, Quaternion, Vector3} from 'three'

// SprongMotion 1.1 BVH uses SMPL names and a down-pointing rest pose for
// collar/arm chains. Give importers a T pose without changing joint trajectories.
const names:Record<string,string>={
  pelvis:'Hips',spine1:'Spine',spine2:'Spine1',spine3:'Spine2',neck:'Neck',head:'Head'
}
const sideNames:Record<string,string>={
  hip:'UpLeg', knee:'Leg', ankle:'Foot', foot:'ToeBase',
  collar:'Shoulder', shoulder:'Arm', elbow:'ForeArm', wrist:'Hand',
}
for(const [side,label] of [['l','Left'],['r','Right']]){
  for(const [part,name] of Object.entries(sideNames))names[side+'_'+part]=label+name
}
const radians=Math.PI/180
const round=(x:number)=>String(Math.round(x*1e6)/1e6)
function basis(name:string) {
  const result=new Quaternion()
  if(/_(collar|shoulder|elbow|wrist)$/.test(name)){
    return result.setFromAxisAngle(new Vector3(0,0,1),name.startsWith('l_')?-Math.PI/2:Math.PI/2)
  }
  if(name==='neck'||name==='head')return result.setFromAxisAngle(new Vector3(1,0,0),Math.PI/2)
  return result
}

/** Convert a model take in centimetres. Retiming changes only the BVH frame interval. */
export function normalizeTake(raw:string, seconds:number):ArrayBuffer {
  const [hierarchy,body]=raw.trim().split(/\r?\nMOTION\r?\n/)
  if(!body)throw Error('缺少模型输出的 BVH 动画。')
  const stack:Quaternion[]=[]
  const joints:{parentInv:Quaternion;local:Quaternion}[]=[]
  let local=new Quaternion()
  let parentInv=new Quaternion()
  const header=hierarchy.split(/\r?\n/).map(line=>{
    const match=line.match(/\b(?:ROOT|JOINT) (\w+)/)
    if(match){
      if(!names[match[1]])throw Error('模型返回了未知关节。')
      local=basis(match[1])
      parentInv=(stack.at(-1)??new Quaternion()).clone().invert()
      joints.push({parentInv,local})
      return line.replace(match[1],names[match[1]])
    }
    if(line.includes('{'))stack.push(local)
    if(line.includes('}'))stack.pop()
    if(line.includes('CHANNELS')&&!line.trim().endsWith('Zrotation Yrotation Xrotation')){
      throw Error('模型旋转通道与当前适配器不匹配。')
    }
    return line.replace(/OFFSET (.+)$/,(_,values:string)=>{
      const v=new Vector3().fromArray(values.split(/\s+/).map(Number)).applyQuaternion(parentInv)
      return 'OFFSET '+v.toArray().map(round).join(' ')
    })
  })
  const [frames,,...source]=body.split(/\r?\n/)
  if(joints.length!==22||source.length<2||source.length!==Number(frames.split(':')[1])){
    throw Error('模型输出的骨架或帧数不完整。')
  }
  const rotation=new Quaternion(),euler=new Euler()
  const output=source.map(frame=>{
    const values=frame.trim().split(/\s+/).map(Number)
    if(values.length!==69||values.some(x=>!Number.isFinite(x)))throw Error('动作存在无效姿势。')
    joints.forEach(({parentInv,local},i)=>{
      if(parentInv.w===1&&local.w===1)return
      const k=3*(i+1)
      euler.set(values[k+2]*radians,values[k+1]*radians,values[k]*radians,'ZYX')
      // For an old rotation R this is B_parent^-1 R B_joint. The same
      // B_parent^-1 is applied to the child OFFSET in the hierarchy above.
      rotation.setFromEuler(euler).premultiply(parentInv).multiply(local)
      euler.setFromQuaternion(rotation,'ZYX')
      values[k]=euler.z/radians
      values[k+1]=euler.y/radians
      values[k+2]=euler.x/radians
    })
    return values.map(round).join(' ')
  })
  const step=seconds/(output.length-1)
  return new TextEncoder().encode([...header,'MOTION',frames,'Frame Time: '+step,...output,''].join('\n')).buffer
}
