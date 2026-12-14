import {Vector3,Quaternion} from 'three'
import {readPack,copyArchive,sha,bytesOf} from '../pack.mjs'
import {readExchange} from '../exchange/index.mjs'
import {armSample,target} from '../exchange/solver.mjs'

const need=(ok,message)=>{if(!ok)throw Error(message)}
const arr=v=>[v.x,v.y,v.z]
const point=([x,y,z])=>({x,y,z})
const rot=([x,y,z,w])=>({x,y,z,w})
const vec=p=>new Vector3(...p)
const read=b=>JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(b))
const dist=(a,b)=>vec(a).distanceTo(vec(b))
const unit=q=>new Quaternion(...q).normalize()

function axial(a,b,q,radians){
  const direction=vec(arr(b)).sub(vec(arr(a)))
  need(direction.length()>1e-6&&Number.isFinite(radians)&&Math.abs(radians)<=Math.PI,'轴转目标无效')
  if(radians===0)return q
  const delta=new Quaternion().setFromAxisAngle(direction.normalize(),-radians)
  return rot(unit([...arr(q),q.w]).premultiply(delta).normalize().toArray())
}

async function roll(input,twist){
  const plan=read(twist),track=structuredClone(input.track)
  need(plan.copy===input.signature&&plan.frames.length===track.duration,'轴扭计划与肘位版不符')
  const keys=new Map(track.keys.map(k=>[k.tick,k.give]))
  let count=0
  for(const [i,f] of plan.frames.entries()){
    need(f.tick===i,'轴扭帧号错误')
    if(f.upperRadians===0&&f.forearmRadians===0)continue
    const arm=keys.get(i)
    need(arm?.active&&Number.isFinite(arm.radians),'轴扭超出肘位调整范围')
    arm.nextAq=axial(arm.a,arm.nextB,arm.nextAq,f.upperRadians)
    arm.nextBq=axial(arm.nextB,arm.nextC,arm.nextBq,f.forearmRadians)
    arm.upperRadians=f.upperRadians
    arm.forearmRadians=f.forearmRadians
    count++
  }
  need(count>0,'空轴扭调整')
  track.calibration={axis:await sha(twist),base:input.signature}
  const pack=await readPack(input.bytes)
  const json=bytesOf(track),token=await sha(json)
  need(json.length<1048507,'轨道过长')
  pack.doc.handoffs[0].holdTrack='EX2.'+token+'.'+new TextDecoder().decode(json)
  const bytes=await copyArchive(pack,pack.doc)
  return {bytes,signature:await sha(bytes),track,token,changed:input.changed}
}

// Right-handed SDK space. Apply the shortest swing from the *current* bone,
// independent of the preceding IK solve. The hand stays in world space.
export function swivel(arm,radians){
  const {upper,lower,hand}=arm
  const numbers=(p,n)=>Array.isArray(p)&&p.length===n&&p.every(Number.isFinite)
  need([upper,lower,hand].every(j=>numbers(j?.p,3)&&numbers(j.q,4)&&
    Math.abs(Math.hypot(...j.q)-1)<.0001)&&Number.isFinite(radians)&&Math.abs(radians)<=Math.PI,
    '缺少肩肘腕或有效的单帧角度')
  const a=vec(upper.p),b=vec(lower.p),d=vec(hand.p)
  const leg=b.clone().sub(a),axis=d.clone().sub(a)
  need(axis.length()>1e-6&&leg.length()>1e-6&&b.distanceTo(d)>1e-6,'手臂长度退化')
  if(radians===0)return structuredClone(arm)
  axis.normalize()
  need(axis.clone().cross(leg).length()>1e-6,'直臂没有确定的肘面')
  const e=leg.clone().applyAxisAngle(axis,radians).add(a)
  function swing(q,from,to){
    from.normalize()
    to.normalize()
    need(from.dot(to)>-1+1e-8,'弯曲方向不唯一')
    return unit(q).premultiply(new Quaternion().setFromUnitVectors(from,to)).normalize().toArray()
  }
  return {upper:{p:a.toArray(),q:swing(upper.q,leg,e.clone().sub(a))},
    lower:{p:e.toArray(),q:swing(lower.q,d.clone().sub(b),d.clone().sub(e))},hand:structuredClone(hand)}
}

export async function rehearse(parent,receipt,files){
  const pack=await readPack(Uint8Array.from(parent))
  const track=await readExchange(pack.doc)
  const inputs=Object.fromEntries(['world','states','poles'].map(k=>[k,Uint8Array.from(files[k])]))
  const plan=read(inputs.poles),world=read(inputs.world),{states}=read(inputs.states)
  const cue=track.link,n=track.duration
  need(plan.copy===pack.signature&&plan.copy===receipt.copy&&receipt.frame===cue.frame&&
    receipt.duration===n&&n===world.checkedReverse&&world.frames.length===n&&states.length===n&&
    plan.frames.length===n&&world.fps===receipt.fps&&receipt.fps===track.fps,'方案与交接源文件不符')
  for(const key of ['world','states'])need(await sha(inputs[key])===receipt.files[key+'.json'],'前一版采样已变')
  const keys=new Map(track.keys.map(k=>[k.tick,k]))
  const changed=[]
  for(const [tick,f] of plan.frames.entries()){
    const frame=world.frames[tick],row=states[tick].row
    need(f.tick===tick&&tick===frame.tick&&row.tick===tick&&Number.isFinite(f.radians),'关键帧时序错误')
    if(f.radians===0)continue
    const owner=tick<cue.frame?cue.giver:cue.receiver
    need(tick>=cue.carryStart&&(cue.carryEnd<0||tick<cue.carryEnd)&&row.owner===owner&&row.reachable,'超出持有时段')
    const actors=frame.actors.filter(a=>a.id===cue.giver)
    need(actors.length===1,'递出者未找到或重复')
    const input=armSample(actors[0],cue.giverHand)
    const hand=row.hands.find(h=>h.actor===cue.giver&&h.hand===cue.giverHand)
    need(hand&&dist(input.hand.p,target(arr(hand.wrist)))<1e-5,'腕点与关节不同步')
    // Sampling mirrors X. A rotation about a reflected axis changes sign.
    const out=swivel(input,-f.radians)
    const q=row.rotation
    const key=keys.get(tick)??{tick,owner,prop:point(target(arr(row.position))),
      rotation:rot([q.x,-q.y,-q.z,q.w]),scale:row.scale,take:{active:false}}
    const prior=key.give?.active?key.give:{a:point(input.upper.p),b:point(input.lower.p),
      c:point(input.hand.p),qa:rot(input.upper.q),qb:rot(input.lower.q),qc:rot(input.hand.q),nextC:point(input.hand.p)}
    need(key.owner===owner&&dist(arr(prior.a),input.upper.p)<1e-5&&dist(arr(prior.nextC),input.hand.p)<1e-5,
      '上一版腕部未到达计划位置')
    if(key.give?.active)need(dist(arr(prior.nextB),input.lower.p)<1e-5,'上一版肘部未到达计划位置')
    need(tick!==cue.frame||(!key.take.active&&dist(arr(prior.c),arr(prior.nextC))===0),'换手时不得移动腕点')
    const nextB=point(out.lower.p)
    key.give={active:true,a:prior.a,b:prior.b,c:prior.c,qa:prior.qa,qb:prior.qb,qc:prior.qc,
      nextB,nextC:prior.nextC,nextAq:rot(out.upper.q),nextBq:rot(out.lower.q),radians:f.radians,
      elbowMM:1000*dist(input.lower.p,out.lower.p)}
    changed.push(tick)
    keys.set(tick,key)
  }
  need(changed.length>0,'空调整不另存')
  const patch={...track,schema:'cine/swivel@1',parent:pack.signature,parentPlan:track.plan,
    parentWorld:receipt.files['world.json'],plan:await sha(inputs.poles),keys:[...keys.values()].sort((a,b)=>a.tick-b.tick)}
  const json=bytesOf(patch),token=await sha(json)
  need(json.length<1048507,'轨道过长')
  const doc=structuredClone(pack.doc)
  doc.handoffs[0].holdTrack='EX2.'+token+'.'+new TextDecoder().decode(json)
  const bytes=await copyArchive(pack,doc)
  const after=await readPack(bytes)
  need(after.doc.handoffs[0].holdTrack===doc.handoffs[0].holdTrack,'重开轨道不一致')
  const proposal={bytes,signature:after.signature,track:patch,token,changed}
  if(!files.twist)return proposal
  return roll(proposal,Uint8Array.from(files.twist))
}
