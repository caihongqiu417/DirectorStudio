import {readPack,copyArchive,bytesOf,sha} from '../pack.mjs'
import {steer,target,armSample} from './solver.mjs'
const need=(x,m)=>{if(!x)throw Error(m)}
const obj=([x,y,z])=>({x,y,z})
const rot=([x,y,z,w])=>({x,y,z,w})
const xyz=p=>[p.x,p.y,p.z]
const canonical=o=>Array.isArray(o)?o.map(canonical):o&&typeof o==='object'?
  Object.fromEntries(Object.keys(o).sort().map(k=>[k,canonical(o[k])])):typeof o==='number'?Math.fround(o):o
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b))
const decoder=new TextDecoder('utf-8',{fatal:true})
const schema='cine/exchange@1'
const sign=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
export function bound(doc){
  const [cue]=doc.handoffs??[]
  need(cue&&doc.handoffs.length===1&&cue.giver!==cue.receiver&&!cue.missOnPurpose&&!doc.cineArm,
    '请选择唯一正常交接，落空和联合手臂轨须分别复核')
  const prop=doc.props.find(p=>p.id===cue.prop)
  const {holdTrack,...link}=cue
  const fields=['id','position','yaw','terrainFollow','motionMatching','keepSourceFeet','path','actions','poses','gaze','shapeDrivers','secondary','hiddenParts']
  const cast=[cue.giver,cue.receiver].map(id=>{
    const a=doc.actors.find(a=>a.id===id)
    need(a,'缺少交接演员')
    return Object.fromEntries(fields.filter(k=>Object.hasOwn(a,k)).map(k=>[k,a[k]]))
  })
  need(prop?.asset&&Number.isSafeInteger(cue.frame)&&cue.frame>=0&&cue.frame<doc.duration,'道具或交接时间不符')
  return {link,asset:prop.asset,cast,fps:doc.fps,duration:doc.duration}
}

function arm(actor,side,delta){
  if(delta.every(x=>x===0))return {active:false}
  const input=armSample(actor,side)
  const {pose,degrees,elbowMM}=steer(input,delta)
  return {active:true,a:obj(input.upper.p),b:obj(input.lower.p),c:obj(input.hand.p),
    qa:rot(input.upper.q),qb:rot(input.lower.q),qc:rot(input.hand.q),
    nextB:obj(pose.lower.p),nextC:obj(pose.hand.p),nextAq:rot(pose.upper.q),nextBq:rot(pose.lower.q),
    angle:Math.max(...degrees),elbowMM}
}

export async function readExchange(doc){
  const key=doc.handoffs?.[0]?.holdTrack
  need(typeof key==='string'&&key.startsWith('EX1.')&&key[68]==='.'&&key.length<=1048576,'不是双臂交接修正')
  const json=key.slice(69)
  need(await sha(new TextEncoder().encode(json))===key.slice(4,68),'修正轨道已改变')
  const track=JSON.parse(json)
  const {schema:kind,source,world,states,plan,keys,...binding}=track
  need(kind===schema&&[source,world,states,plan].every(sign)&&same(binding,bound(doc)),'走位、演员或交接已经变化')
  const point=p=>p&&[p.x,p.y,p.z].every(Number.isFinite)
  const orientation=q=>point(q)&&Number.isFinite(q.w)&&Math.abs(Math.hypot(q.x,q.y,q.z,q.w)-1)<.0001
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
  const valid=a=>a?.active===false||(a?.active===true&&[a.a,a.b,a.c,a.nextB,a.nextC].every(point)&&
    [a.qa,a.qb,a.qc,a.nextAq,a.nextBq].every(orientation)&&
    Math.abs(dist(a.a,a.b)-dist(a.a,a.nextB))<1e-5&&Math.abs(dist(a.b,a.c)-dist(a.nextB,a.nextC))<1e-5)
  need(Array.isArray(keys)&&keys.length>0&&keys.every((v,i)=>Number.isSafeInteger(v.tick)&&v.tick>=binding.link.carryStart&&
    v.tick<doc.duration&&(!i||v.tick>keys[i-1].tick)&&v.tick!==binding.link.frame&&(binding.link.carryEnd<0||v.tick<binding.link.carryEnd)&&
    v.owner===(v.tick<binding.link.frame?binding.link.giver:binding.link.receiver)&&
    point(v.prop)&&point(v.scale)&&orientation(v.rotation)&&valid(v.give)&&valid(v.take)&&(v.give.active||v.take.active)),'修正时段无效')
  return track
}

// Only builds a private rehearsal. No approval is inferred from pose reachability.
export async function rehearse(input,receipt,files){
  const base=Uint8Array.from(input),seal=structuredClone(receipt)
  const data=Object.fromEntries(['states','world','target'].map(k=>[k,Uint8Array.from(files[k])]))
  const pack=await readPack(base),doc=structuredClone(pack.doc)
  const binding=bound(doc),{link:cue,duration:n}=binding
  need(!doc.handoffs[0].holdTrack&&seal.copy===pack.signature&&seal.frame===cue.frame&&seal.fps===doc.fps&&seal.duration===n,
    '交接原件或帧段已改变')
  for(const k of ['world','states'])need(await sha(data[k])===seal.files[k+'.json'],'采样内容与原件不符')
  const plan=JSON.parse(decoder.decode(data.target))
  const world=JSON.parse(decoder.decode(data.world)),{states}=JSON.parse(decoder.decode(data.states))
  need(plan.copy===seal.copy&&plan.frames.length===n&&world.frames.length===n&&world.checkedReverse===n&&
    world.fps===doc.fps&&states.length===n,'请使用完整正反采样')
  const keys=[]
  for(let t=0;t<n;t++){
    const f=plan.frames[t],w=world.frames[t],row=states[t].row
    need(f.tick===t&&w.tick===t&&row.tick===t,'帧号错位')
    const g=target(f.giverDelta),r=target(f.receiverDelta)
    if(!Math.hypot(...g,...r))continue
    const owner=t<cue.frame?cue.giver:cue.receiver
    need(t!==cue.frame&&t>=cue.carryStart&&(cue.carryEnd<0||t<cue.carryEnd)&&row.owner===owner,
      '不能改变交接帧或未持有时段')
    const read=(id,side,delta)=>{
      const match=w.actors.filter(a=>a.id===id)
      need(match.length===1,'采样演员缺失或重复')
      const expected=arm(match[0],side,delta)
      if(expected.active){
        const hand=row.hands.find(h=>h.actor===id&&h.hand===side)
        need(hand&&Math.hypot(...target(xyz(hand.wrist)).map((x,i)=>x-xyz(expected.c)[i]))<1e-5,'手腕记录不符')
      }
      return expected
    }
    const give=read(cue.giver,cue.giverHand,g),take=read(cue.receiver,cue.receiverHand,r)
    const q=row.rotation
    keys.push({tick:t,give,take,owner,prop:obj(target(xyz(row.position))),
      rotation:rot([q.x,-q.y,-q.z,q.w]),scale:row.scale})
  }
  const track={schema,source:seal.copy,world:seal.files['world.json'],states:seal.files['states.json'],
    plan:await sha(data.target),...binding,keys}
  const encoded=bytesOf(track)
  need(encoded.length<1048507,'修正轨过长，请分段重采')
  const token=await sha(encoded)
  doc.handoffs[0].holdTrack='EX1.'+token+'.'+decoder.decode(encoded)
  const bytes=await copyArchive(pack,doc)
  const after=await readPack(bytes)
  need(same(track,await readExchange(after.doc)),'重开后动作不一致')
  return {bytes,signature:after.signature,token,track}
}
