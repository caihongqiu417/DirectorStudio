import {Quaternion,Vector3} from 'three'
import {sha,readPack,copyArchive,bytesOf} from '../pack.mjs'

const need=(ok,msg)=>{if(!ok)throw Error(msg)}
const vec=p=>new Vector3(p.x,p.y,p.z)
const decode=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes)
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function axis(a,b,q,radians){
  const dir=vec(b).sub(vec(a))
  const input=new Quaternion(q.x,q.y,q.z,q.w)
  need(dir.length()>1e-5&&Math.abs(input.length()-1)<.0001&&
    Number.isFinite(radians)&&Math.abs(radians)<=Math.PI/180,'骨段或袖口补偿角超出范围')
  if(radians===0)return q
  // The measured world is reflected through X when entering the SDK.
  const delta=new Quaternion().setFromAxisAngle(dir.normalize(),-radians)
  const {x,y,z,w}=input.normalize().premultiply(delta).normalize()
  return {x,y,z,w}
}

export async function prepare(packBytes,twistBytes){
  const pack=await readPack(packBytes),raw=Uint8Array.from(twistBytes)
  const plan=JSON.parse(decode(raw))
  const doc=structuredClone(pack.doc),cue=doc.handoffs[0],text=cue.holdTrack
  need(doc.handoffs.length===1&&text?.startsWith('EX3.')&&text[68]==='.'&&
    await sha(new TextEncoder().encode(text.slice(69)))===text.slice(4,68),'缺少已核实的肩带轨')
  const track=JSON.parse(text.slice(69))
  need(track.schema==='cine/clavicle@1'&&!track.residual&&plan.copy===pack.signature&&
    same(track.link,((({holdTrack,...rest})=>rest)(cue)))&&
    plan.frames.length===track.duration&&doc.duration===track.duration&&doc.fps===track.fps,'过期方案或作品不符')
  const keys=new Map(track.keys.map(k=>[k.tick,k]))
  const changed=[]
  for(const [i,{tick,upperRadians,forearmRadians}] of plan.frames.entries()){
    need(tick===i,'角度帧序不一致')
    if(upperRadians===0&&forearmRadians===0)continue
    const item=keys.get(i),arm=item?.give
    need(i>cue.frame&&arm?.active&&arm.lift&&item.owner===cue.receiver,'只允许已采集的递出方退手帧')
    arm.nextAq=axis(arm.nextA,arm.nextB,arm.nextAq,upperRadians)
    arm.nextBq=axis(arm.nextB,arm.nextC,arm.nextBq,forearmRadians)
    changed.push(i)
  }
  need(changed.length,'没有有效改动')
  track.residual={copy:pack.signature,axis:await sha(raw)}
  const json=bytesOf(track),token=await sha(json)
  need(json.length<1048507,'轨道容量不足')
  cue.holdTrack='EX3.'+token+'.'+decode(json)
  const bytes=await copyArchive(pack,doc)
  const check=await readPack(bytes)
  need(same(check.doc,doc),'重开轨道不一致')
  return {bytes,token,track,changed,signature:check.signature}
}
