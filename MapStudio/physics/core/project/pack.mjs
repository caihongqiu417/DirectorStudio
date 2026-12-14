// In-memory Director packages. Nothing from the archive is extracted to disk.
import {unzipSync,zipSync} from 'fflate'
import {Euler,Quaternion,Matrix4} from 'three'
import {appendProp} from './contact/model.mjs'
import {preview as applyApproach} from './early/candidate.mjs'
import {receiverPreview} from './early/receiver.mjs'
import {sweepPreview} from './sweep/pose.mjs'
import {previewAngle} from './handle/rotation.mjs'

const utf8=new TextEncoder(),text=new TextDecoder('utf-8',{fatal:true})
const project='project.director',manifest='package.sha256'
const requireOK=(ok,reason)=>{if(!ok)throw Error(reason)}
export const bytesOf=value=>utf8.encode(JSON.stringify(value))
export const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  x=>x.toString(16).padStart(2,'0')).join('')

function checkedName(name){
  if([project,manifest,'作品说明.txt'].includes(name))return
  const [kind,file,...rest]=name.split('/')
  const rules={Models:/^[0-9a-f]{64}\.glb$/,Motions:/^[0-9a-f]{64}\.bvh$/,FaceCapture:/^[0-9a-f]{64}\.csv$/,
    Environments:/^[0-9a-f]{64}\.hdr$/,Media:/^.+\.wav$/i,Credits:/^.+\.txt$/i,
    LookMedia:/^(?:.+\.(?:jpg|png|jpeg|img)|[0-9a-f]{64}\.cube)$/i}
  requireOK(Object.hasOwn(rules,kind)&&!rest.length&&file&&file===file.trim()&&name.length<=220&&
    !/[\u0000-\u001f<>:"\\|?*]/.test(file)&&!/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)\s*\./i.test(file)&&
    rules[kind].test(file),'不支持的作品附件路径 '+name)
}
export async function readPack(input){
  requireOK(input instanceof Uint8Array&&input.length<256*1024**2,'离线版支持小于 256 MiB 的作品包')
  const bytes=new Uint8Array(input)
  const keys=new Set()
  let total=0
  const parts=unzipSync(bytes,{filter:({name,originalSize})=>{
    checkedName(name)
    const key=name.toLowerCase()
    requireOK(!keys.has(key)&&keys.size<8192,'附件重名或数量超过限制')
    keys.add(key)
    total+=originalSize
    requireOK(total<=256*1024**2&&originalSize<=(name===manifest?4:128)*1024**2,'附件超过离线预览容量')
    return true
  }})
  requireOK(parts[project]&&parts[manifest]&&keys.size===Object.keys(parts).length,'缺少工程、清单或附件')
  const hashes=new Map()
  const lines=text.decode(parts[manifest]).split(/\r?\n/)
  if(lines.at(-1)==='')lines.pop()
  for(const line of lines){
    const name=line.slice(66)
    requireOK(/^[0-9a-f]{64}  .+$/.test(line)&&name!==manifest&&!hashes.has(name)&&Object.hasOwn(parts,name),
      '作品清单存在无效或重复条目')
    hashes.set(name,line.slice(0,64))
  }
  for(const [name,file] of Object.entries(parts)){
    if(name===manifest)continue
    const sum=await sha(file)
    requireOK(sum===hashes.get(name),'文件内容与清单不一致 '+name)
    if(/^(Models|Motions|FaceCapture|Environments)\//.test(name))requireOK(name.split('/')[1].startsWith(sum+'.'),'资源编号与文件不符')
  }
  const doc=JSON.parse(text.decode(parts[project]))
  requireOK([doc.actors,doc.props,doc.shots,doc.dialogue].every(Array.isArray)&&doc.stage&&
    Number.isInteger(doc.fps)&&doc.fps>0&&Number.isInteger(doc.duration)&&doc.duration>0,'无效的导演工程')
  for(const list of [doc.actors,doc.props]){
    requireOK(list.every(o=>typeof o.id==='string'&&o.id)&&new Set(list.map(o=>o.id)).size===list.length,'对象编号重复或缺失')
  }
  return {doc,parts,hashes,bytes,signature:await sha(bytes)}
}

export async function copyArchive(pack,doc){
  const files={...pack.parts,[project]:bytesOf(doc)}
  delete files[manifest]
  const lines=[]
  for(const [path,file] of Object.entries(files)){
    const digest=await sha(file)
    if(path!==project)requireOK(pack.hashes.get(path)===digest,'附件已经变动，请重新打开原作品')
    lines.push(digest+'  '+path+'\n')
  }
  files[manifest]=utf8.encode(lines.join(''))
  const bytes=zipSync(files,{level:4,mtime:new Date(2000,0,1)})
  const check=await readPack(bytes)
  for(const [path,sum] of pack.hashes)if(path!==project)
    requireOK(check.hashes.get(path)===sum,'副本未能保留原始附件')
  return bytes
}
const vector=([x,y,z])=>({x,y,z})
const closest=(x,ref)=>x+360*Math.round((ref-x)/360)
const diff=(a,b)=>a.reduce((n,v,i)=>n+(v-b[i])**2,0)
export function asEuler(rotation,previous=[0,0,0]){
  const [x,y,z,w]=rotation
  const q=new Quaternion(x,-y,-z,w).normalize()
  const m=new Matrix4().makeRotationFromQuaternion(q).elements
  const cosine=Math.hypot(m[1],m[5])
  const a=[Math.atan2(-m[9],cosine),Math.atan2(m[8],m[10]),Math.atan2(m[1],m[5])].map(n=>n*180/Math.PI)
  // At gimbal lock Y and Z are coupled. Keep the prior Z to avoid rotating
  // both axes at once while the prop settles onto a flat surface.
  if(cosine<1e-8){
    a[2]=previous[2]
    a[1]=Math.atan2(-m[2],m[0])*180/Math.PI+Math.sign(a[0])*a[2]
  }
  // Both YXZ branches encode the same rotation. Avoid 360 degree spins
  // when the host interpolates authored Euler keys at subframes.
  const choices=[a,[180-a[0],a[1]+180,a[2]+180]].map(v=>v.map((n,i)=>closest(n,previous[i])))
  const best=choices.sort((u,v)=>diff(u,previous)-diff(v,previous))[0]
  const test=new Quaternion().setFromEuler(new Euler(...best.map(n=>n*Math.PI/180),'YXZ'))
  requireOK(test.angleTo(q)<.001,'旋转转换误差过大，请保留原作品')
  // Native PropTransformKey angles are single-precision. Canonicalize only
  // generated angles so browser and Node libm round-off cannot fork the file.
  return best.map(Math.fround)
}
export function dropKeys(frames){
  let angles
  return frames.map(({tick,position,rotation,scale})=>{
    requireOK([position,rotation,scale].every((v,i)=>Array.isArray(v)&&v.length===(i===1?4:3)&&v.every(Number.isFinite))&&
      Math.hypot(...rotation)>.99&&Math.hypot(...rotation)<1.01&&scale.every(s=>s>0),'道具姿态或缩放无效')
    angles=asEuler(rotation,angles)
    return {frame:tick,position:vector([-position[0],position[1],position[2]]),rotation:vector(angles),
      scale:vector(scale),curve:'Linear'}
  })
}
export function patchDocument(doc,plan,frames){
  const {id,start,kind,link}=plan
  if(kind==='contact')return appendProp(doc,plan,frames,dropKeys)
  const out=structuredClone(doc)
  const prop=out.props.find(o=>o.id===id)
  requireOK(prop&&!prop.terrainFollow&&!prop.physics?.enabled&&!prop.bake?.poses?.length&&!prop.clothBake?.frames&&
    !prop.motion?.length&&!out.contacts?.some(c=>c.target===id),'目标存在其他运动或接触轨，不能安全合并')
  requireOK(Number.isSafeInteger(start)&&start>0&&start<doc.duration&&frames.length===doc.duration-start&&
    frames.every((f,i)=>f.tick===start+i&&f.id===id),'请先计算完整的释放轨迹')
  const transfers=out.handoffs?.filter(h=>h.prop===id)??[],wear=prop.wear??[]
  if(kind==='handoff'){
    const h=transfers[0]
    requireOK(!wear.length&&transfers.length===1&&h.id===link&&h.frame<start&&
      (h.carryEnd<0||h.carryEnd>=start),'交接区间与候选不一致')
    const actor=out.actors.find(a=>a.id===h.receiver)
    requireOK(actor&&!actor.path?.length&&!actor.routePlanning?.configured&&!actor.terrainFollow&&
      !out.bodyTakes?.some(b=>b.actor===actor.id),'接收者有额外走位或地形轨，请单独处理')
    const d=plan.offset
    requireOK(Array.isArray(d)&&d.length===3&&d.every(Number.isFinite),'缺少接收者走位')
    actor.position.x-=d[0]
    actor.position.y+=d[1]
    actor.position.z+=d[2]
    h.missOnPurpose=true
    h.release=start-h.frame-1
    h.carryEnd=start
    if(plan.pose){
      const key=plan.pose,giver=out.actors.find(a=>a.id===h.giver)
      requireOK(giver&&key.start===start&&key.fadeIn===0&&key.hold>=1&&key.fadeOut>0&&key.weight>0&&key.weight<=1&&
        key.id&&key.joints?.length&&!giver.poses?.some(k=>k.id===key.id)&&
        key.joints.every(j=>['UpperArm','Forearm','Hand'].some(b=>j.joint===h.giverHand+b)&&
          ['x','y','z'].every(k=>Number.isFinite(j.degrees?.[k]))),'手臂缓出键与原表演不兼容')
      giver.poses??=[]
      giver.poses.push(structuredClone(key))
    }
  }else if(kind==='wear'){
    requireOK(transfers.length===0&&wear.length===1&&wear[0].id===link&&wear[0].start<start&&
      wear[0].end>=start,'持物区间与候选不一致')
    wear[0].end=start-1
  }else requireOK(kind==='free'&&!wear.length&&!transfers.length,'该物件仍有其他持有者')
  prop.motion=[{frame:start-1,position:prop.position,rotation:prop.rotation,scale:prop.scale,curve:'Hold'},...dropKeys(frames)]
  let updated=out
  for(const [changes,apply] of [[plan.approach,applyApproach],[plan.withdraw,receiverPreview],[plan.crossing,sweepPreview]]){
    if(!changes)continue
    requireOK(kind==='handoff'&&changes.length&&changes.every(e=>e.cueId===link),'手部姿势与交接不匹配')
    updated=apply(updated,changes)
  }
  return plan.angle?previewAngle(updated,plan.angle):updated
}

// Source and confirmation stay in the host. Do not accept an archive path or
// arbitrary destination from the project. An undo exports the untouched bytes.
export async function exportCopy(input,plan,frames){
  const pack=await readPack(input)
  requireOK(pack.signature===plan.signature,'作品已变更，请重新采样')
  if(plan.start==null)return pack.bytes
  return copyArchive(pack,patchDocument(pack.doc,plan,frames))
}
