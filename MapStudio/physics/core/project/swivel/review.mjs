import {readPack,bytesOf,sha} from '../pack.mjs'
import {readExchange} from '../exchange/index.mjs'
import {audit} from '../exchange/review.mjs'

const need=(ok,msg)=>{if(!ok)throw Error(msg)}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const exact=(a,b)=>a instanceof Uint8Array&&a.length===b.length&&b.every((x,i)=>x===a[i])
const small=x=>Number.isFinite(x)&&x>=0&&x<.001
const digest=x=>sha(bytesOf(x))
const scopes=['ownOtherForearm','partnerForearm','ownOtherHand','partnerHand','prop','ownBody',
  'partnerBody','ownOtherUpper','partnerUpper']

// The two already approved controls are independently reloaded by load.mjs.
// The same work must be recognisable both before and after the retreat was added.
export async function inspect(original,parent,after){
  const track=await readExchange(parent.doc)
  const doc=structuredClone(after.doc)
  const text=doc.handoffs[0].holdTrack
  delete doc.handoffs[0].holdTrack
  need(text.startsWith('EX2.')&&text[68]==='.'&&text.length<=1048576&&
    await sha(new TextEncoder().encode(text.slice(69)))===text.slice(4,68),'调整轨道已改变')
  const e=JSON.parse(text.slice(69))
  const {parent:source,parentPlan,parentWorld,schema,keys,plan,calibration,...binding}=e
  const {schema:_schema,keys:prior,plan:priorPlan,...previous}=track
  need(schema==='cine/swivel@1'&&source===parent.signature&&parentPlan===priorPlan&&
    original.signature===track.source&&same(binding,previous)&&[parentWorld,plan].every(x=>/^[a-f0-9]{64}$/.test(x)),
    '无法对应原版和退手版')
  if(calibration)need([calibration.base,calibration.axis].every(x=>/^[a-f0-9]{64}$/.test(x)),'轴扭依据不完整')
  const base=structuredClone(parent.doc)
  delete base.handoffs[0].holdTrack
  for(const pack of [parent,after]){
    need(same(base,original.doc)&&same(original.doc,doc)&&pack.hashes.size===original.hashes.size&&
      [...original.hashes].every(([k,v])=>k==='project.director'||pack.hashes.get(k)===v),'除交接轨以外的内容发生变化')
  }
  const lookup=new Map(prior.map(k=>[k.tick,k]))
  const pivot=[]
  let last=-1
  for(const key of keys){
    const t=key.tick,arm=key.give,old=lookup.get(t)
    need(t>last&&Number.isSafeInteger(t)&&t<e.duration&&t>=e.link.carryStart&&(e.link.carryEnd<0||t<e.link.carryEnd)&&
      key.owner===(t<e.link.frame?e.link.giver:e.link.receiver),'帧号或归属错误')
    lookup.delete(t)
    last=t
    if(arm.radians===undefined){need(same(key,old),'修改范围扩大');continue}
    need(arm.active&&Number.isFinite(arm.radians)&&Math.abs(arm.radians)<=Math.PI&&arm.radians!==0&&
      same(key.take,old?.take??{active:false})&&same(arm.nextC,old?.give.active?old.give.nextC:arm.c),'接收手或递出腕点被改动')
    if(old?.give.active)need(['a','b','c','qa','qb','qc'].every(k=>same(arm[k],old.give[k])),'改变了原始关节')
    if(t===e.link.frame)need(!key.take.active&&same(arm.c,arm.nextC),'交接帧移动了手腕')
    pivot.push(t)
  }
  need(pivot.length&&!lookup.size,'旧轨道不完整或没有新动作')
  return {track:e,pivot}
}

export function crossCheck(track,pivot,signature,evidence){
  const info=audit(track,signature,evidence)
  const {native,reference:c,change:d,cover,report,alerts}=evidence
  need(same(native.actual,report.receipt)&&same(native.prior,c.original)&&same(native.original,evidence.compare.original)&&
    native.candidate===track.plan&&native.prior.copy===track.parent&&native.prior.files['world.json']===track.parentWorld&&
    same(c.candidate,native.actual)&&c.plan===track.plan&&same(c.keys,pivot)&&
    d.original===track.parent&&d.candidate===signature&&d.originalMesh===native.prior.files['mesh.gz']&&
    d.candidateMesh===native.actual.files['mesh.gz'],'退手版实测未绑定当前工作')
  need(c.rows.length===info.frames&&d.rows.length===info.frames&&small(d.maxInactiveMm)&&small(d.maxQuietMm)&&
    small(d.maxPropMm)&&!c.ownerChanged.length&&!c.propChanged.length&&!c.unexpectedHands.length,'计划外的角色或道具变动')
  const role=report.summary.roles.giver
  const sample=native.data.native
  const {first,last}=cover.trial.caps
  need(first===pivot[0]&&last===pivot.at(-1),'前臂采样未覆盖改动')
  for(const k of ['previous','trial']){
    const w=cover[k]
    need(same(w.receipt,k==='trial'?native.actual:native.prior)&&w.skipped===0&&w.caps.first===first&&
      w.caps.last===last&&w.marks>0&&small(w.jointMM)&&small(w.markMM)&&small(w.jointDeg)&&
      Object.values(w.missing).every(v=>!v.length),'缺少腕肘、皮肤或手部校准点')
    let count=0
    for(const label of scopes){
      const v=w.checks[label]
      need(v.comparisons>0&&v.crossed===0&&v.unresolved===0,'前臂与非相邻部分出现交叠或未决')
      count+=v.comparisons
    }
    need(count===(last-first+1)*42,'前臂与周围部位检查不完整')
  }
  let skin=0,wrist=0
  for(let t=0;t<info.frames;t++){
    const expected=pivot.includes(t)?[role]:[]
    const x=c.rows[t],y=d.rows[t],h=report.rows[t].hands[role]
    need(x.tick===t&&y.tick===t&&same(x.active,expected)&&same(y.active,expected)&&
      x.ownerSame&&x.scaleSame&&!x.unexpectedHands.length&&[x.propMm,x.propDeg,x.wristShiftMm,x.wristTurnDeg,x.targetErrorMm].every(small)&&
      y.maximumMm.length===5&&y.maximumMm.every((mm,i)=>expected.includes(i)?Number.isFinite(mm)&&mm>=0:small(mm)),
      '第 '+t+' 帧出现计划外的手部变化')
    need([['bend','bendDeg'],['wristRelativeStep','relativeDeg'],['elbowStepMm','elbowStepMm']].every(([a,b])=>
      small(Math.abs(sample[a][t]-h[b]))),'姿态与独立复核不符')
    skin=Math.max(skin,y.maximumMm[role])
    wrist=Math.max(wrist,x.wristShiftMm)
  }
  need(Object.values(native.peak.error).every(v=>small(v.value))&&alerts.every(a=>['wristJoin','elbowJoin'].includes(a.kind)&&
    a.tick>=first&&a.tick<=last),'未核对的姿态误差或新增相交')
  return {...info,pivot,first,last,skin,wrist}
}

// Explicit confirmations. History stores exact previously opened package bytes.
export async function openReview(input,seal){
  const {original,parent,candidate,evidence}=structuredClone(input)
  const ref=structuredClone(seal)
  const packs=await Promise.all([original,parent,candidate].map(readPack))
  const labels=['original','parent','candidate']
  need(packs.every((p,i)=>p.signature===ref[labels[i]])&&await digest(evidence)===ref.evidence,'试拍和证据不匹配')
  const {track,pivot}=await inspect(...packs)
  const info=crossCheck(track,pivot,packs[2].signature,evidence)
  let at=0,history=[0],pending=null
  const head=()=>packs[history[at]]
  return {
    get info(){return structuredClone(info)},
    get selected(){return labels[history[at]]},
    get current(){return head().bytes.slice()},
    get canUndo(){return at>0},
    get canRedo(){return at+1<history.length},
    preview(action){
      const index=action==='undo'?history[at-1]:action==='redo'?history[at+1]:labels.indexOf(action)
      need(Number.isInteger(index)&&index>=0&&index!==history[at],'这个操作当前不可用')
      pending={token:crypto.randomUUID(),base:head().signature,action,index,target:packs[index].signature}
      return {...pending}
    },
    cancel(token){need(pending&&pending.token===token,'预览已过期');pending=null},
    commit(bytes,choice){
      need(pending&&choice?.confirm===true&&exact(bytes,head().bytes)&&
        Object.entries(pending).every(([k,v])=>choice[k]===v),'需要确认当前作品和版本')
      const {action,index}=pending
      pending=null
      if(action==='undo')at--
      else if(action==='redo')at++
      else{history=history.slice(0,at+1);history.push(index);at++}
      return head().bytes.slice()
    },
    reopen(bytes){
      const index=packs.findIndex(p=>exact(bytes,p.bytes))
      need(index>=0,'文件不属于当前这组试拍')
      history=index?[0,index]:[0]
      at=history.length-1
      pending=null
    }
  }
}
