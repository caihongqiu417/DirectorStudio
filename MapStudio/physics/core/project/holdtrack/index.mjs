import {readPack,copyArchive,bytesOf,sha} from '../pack.mjs'
import {openHoldPreview} from '../holdfit/review.mjs'

const requireValue=(value,reason)=>{if(!value)throw Error(reason)}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const object=v=>({x:v[0],y:v[1],z:v[2]})
const array=v=>[v.x,v.y,v.z]
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const schema='cine/hold-track@1'
const decoder=new TextDecoder('utf-8',{fatal:true})
const decode=b=>JSON.parse(decoder.decode(b))
const stable=(raw)=>{requireValue(raw instanceof Uint8Array,'缺少文件内容');return Uint8Array.from(raw)}

// Numeric playback inputs are serialized as float32 by the native host.
// Keep the two actor performances and every handoff field, excluding our own tape.
function stageInputs(doc,cue){
  const fields=['id','position','yaw','terrainFollow','motionMatching','keepSourceFeet','path','actions','poses','gaze','shapeDrivers','secondary','hiddenParts']
  const cast=[cue.giver,cue.receiver].map(id=>{
    const actor=doc.actors.find(a=>a.id===id)
    requireValue(actor,'缺少参与交接的演员')
    return Object.fromEntries(fields.filter(k=>actor[k]!==undefined).map(k=>[k,actor[k]]))
  })
  const {holdTrack,...link}=cue
  return {cast,link}
}
function comparable(value){
  if(Array.isArray(value))return value.map(comparable)
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,comparable(value[k])]))
  return typeof value==='number'?Math.fround(value):value
}
function cueFor(doc,track){
  const cues=doc.handoffs?.filter(h=>h.prop===track.prop)??[]
  requireValue(cues.length===1&&cues[0].id===track.cue,'需要唯一对应的交接')
  const cue=cues[0]
  const prop=doc.props.find(p=>p.id===cue.prop)
  requireValue(prop?.asset===track.asset&&track.fps===doc.fps&&track.duration===doc.duration&&
    ['giver','receiver','giverHand','receiverHand','frame','carryStart','carryEnd','release','approach','missOnPurpose'].every(s=>cue[s]===track[s]),
    '道具、手别或交接时段已经变化')
  const {cast,link}=stageInputs(doc,cue)
  requireValue(equal(comparable(track.cast),comparable(cast))&&equal(comparable(track.link),comparable(link)),
    '参与演员的动作、走位或握点已变化，请重新采样')
  return cue
}

function checkRows(track){
  requireValue(track?.schema===schema&&[track.source,track.plan,track.observed].every(digest)&&
    Array.isArray(track.keys)&&track.keys.length>0&&track.keys.length<=track.duration,'持有修正格式无效')
  let previous=-1
  for(const key of track.keys){
    const q=key.rotation
    requireValue(Number.isSafeInteger(key.tick)&&key.tick>previous&&key.tick>=track.carryStart&&key.tick<track.frame&&
      key.tick>=0&&key.tick<track.duration&&array(key.before).every(Number.isFinite)&&
      array(key.delta).every(Number.isFinite)&&Math.hypot(...array(key.delta))<=.01&&
      array(key.scale).every(s=>Number.isFinite(s)&&s>0)&&[q.x,q.y,q.z,q.w].every(Number.isFinite)&&Math.abs(Math.hypot(q.x,q.y,q.z,q.w)-1)<.0001,
      '修正帧超出交接前的持有范围或位姿无效')
    previous=key.tick
  }
}

export async function readTrack(doc,cue){
  const tape=cue.holdTrack
  requireValue(typeof tape==='string'&&tape.length<=1048576&&tape[64]==='.'&&
    await sha(new TextEncoder().encode(tape.slice(65)))===tape.slice(0,64),'持有轨道摘要不符')
  const track=JSON.parse(tape.slice(65))
  checkRows(track)
  requireValue(cueFor(doc,track)===cue,'交接编号不符')
  return track
}

// The receipt comes from the host, independently of the package being edited.
// The prepared session owns its immutable source bytes and never writes files.
export async function prepareHold(input,receipt,files){
  const bytes=stable(input)
  const binding=structuredClone(receipt)
  const data=Object.fromEntries(['plan','scan','states','observed'].map(k=>[k,stable(files[k])]))
  const pack=await readPack(bytes)
  requireValue(pack.signature===binding.copy,'请重新采样当前作品')
  requireValue(!pack.doc.cineArm,'已有手臂联动的作品需要重新联合验收')
  for(const [k,v] of Object.entries(data))requireValue(await sha(v)===binding[k],'采样或复核记录已改变')
  const preview=await openHoldPreview(binding,pack.signature,data.plan,data.scan)
  const {review}=preview
  const plan=decode(data.plan),measured=decode(data.observed),states=decode(data.states).states
  const n=pack.doc.duration
  requireValue(measured.schema==='cine/hold-measure@1'&&measured.copy===binding.copy&&measured.plan===binding.plan&&
    measured.source===plan.vertices&&plan.states===binding.states&&measured.frames===n&&states.length===n&&
    plan.duration===n&&plan.fps===pack.doc.fps&&measured.fps===pack.doc.fps&&measured.fourHandsExact===true&&
    measured.checkedGroups===n*10&&measured.flags===0&&measured.model==='linear'&&
    measured.intervals.length===n-1&&measured.intervals.every((r,t)=>r.tick===t&&r.flags===0&&Number.isInteger(r.checks)&&r.checks>=0)&&
    measured.rows.length===n&&measured.focusMaximumMm<1.5&&measured.maxVertexErrorMm<.001&&equal(measured.changed,review.changed),
    '播放器未完整验证本次修正')
  const prop=pack.doc.props.find(p=>'prop:'+p.id===preview.prop)
  const cue=pack.doc.handoffs?.find(h=>h.prop===prop?.id)
  requireValue(cue&&prop&&!cue.holdTrack,'道具缺少交接或已有持有修正')
  const track={schema,...stageInputs(pack.doc,cue),source:pack.signature,plan:binding.plan,observed:binding.observed,cue:cue.id,
    asset:prop.asset,prop:prop.id,fps:pack.doc.fps,duration:n,keys:[]}
  for(const field of ['giver','receiver','giverHand','receiverHand','carryStart','frame','carryEnd','approach','release','missOnPurpose']){
    track[field]=cue[field]
  }
  for(let t=0;t<n;t++){
    const row=states[t].row,checked=measured.rows[t]
    const prior=array(row.position)
    const pose=preview.at({copy:pack.signature,prop:preview.prop,tick:t,position:prior,space:'unity'})
    requireValue(t===row.tick&&t===checked.tick&&states[t].geometry===checked.source&&checked.minimumMm>0&&
      checked.closest.length===10&&distance(pose,array(checked.position))<1e-6,'播放器姿态或蒙皮不匹配')
    if(!review.changed.includes(t))continue
    // Reachability describes the exchange, not ownership before it.
    requireValue(row.owner===cue.giver&&row.contact&&(row.reachable||cue.missOnPurpose===true),'递出手未持有该物件')
    const delta=plan.frames[t].delta
    // The portable tape is right-handed in metres. Native transforms mirror X.
    const q=row.rotation
    track.keys.push({tick:t,before:object([-prior[0],prior[1],prior[2]]),delta:object(delta),
      rotation:{x:q.x,y:-q.y,z:-q.z,w:q.w},scale:row.scale})
  }
  cueFor(pack.doc,track)
  checkRows(track)
  const encoded=bytesOf(track)
  requireValue(encoded.length<=1048511,'姿态记录过长，请按交接片段重新采样')
  const token=await sha(encoded)
  const tape=token+'.'+decoder.decode(encoded)
  const info={title:pack.doc.title,source:pack.signature,token,prop:prop.id,fps:track.fps,duration:n,
    frames:review.changed,missOnPurpose:cue.missOnPurpose,maximumMM:review.peakOffset.mm,rows:review.rows.map(r=>({...r,
      observed:measured.rows[r.tick].skinMm,pad:measured.rows[r.tick].padMm}))}
  let saved
  async function check(current,expected){
    requireValue(await sha(stable(current))===expected,'当前版本已改变，不能套用此次操作')
  }
  async function candidate(){
    const doc=structuredClone(pack.doc)
    cueFor(doc,track).holdTrack=tape
    const copy=await copyArchive(pack,doc)
    const parsed=await readPack(copy)
    const reopened=await readTrack(parsed.doc,cueFor(parsed.doc,track))
    requireValue(equal(reopened,track),'重开轨道不一致')
    return {bytes:copy,signature:parsed.signature}
  }
  async function resume(file){
    const existing=stable(file)
    const expected=await candidate()
    await check(existing,expected.signature)
    saved=expected
    return existing
  }
  async function commit(current,approval){
    requireValue(approval?.confirm===true&&approval.token===token,'请先核对原版和修正，再确认另存')
    await check(current,pack.signature)
    const {bytes:copy,signature}=await candidate()
    await check(current,pack.signature)
    saved={bytes:copy.slice(),signature}
    return {bytes:copy,signature}
  }
  async function undo(current){
    requireValue(saved,'尚未确认另存')
    await check(current,saved.signature)
    return bytes.slice()
  }
  async function redo(current){
    requireValue(saved,'尚未确认另存')
    await check(current,pack.signature)
    return saved.bytes.slice()
  }
  return Object.freeze({preview:()=>structuredClone(info),commit,resume,undo,redo})
}
