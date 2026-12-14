import {sha,bytesOf,readPack} from '../pack.mjs'
import {audit} from '../exchange/review.mjs'

const need=(x,msg)=>{if(!x)throw Error(msg)}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const matches=(a,b)=>a instanceof Uint8Array&&a.length===b.length&&b.every((x,i)=>x===a[i])
const small=v=>Number.isFinite(v)&&v>=0&&v<.001
const tags=['original','parent','candidate']

async function decode(pack,prefix){
  const text=pack.doc.handoffs[0].holdTrack
  need(text.startsWith(prefix+'.')&&text[68]==='.'&&text.length<=1048576&&
    text.slice(4,68)===await sha(new TextEncoder().encode(text.slice(69))),'交接轨道不完整')
  return JSON.parse(text.slice(69))
}

export async function inspect(packs,evidence){
  const [source,parent,after]=packs
  const [a,b]=await Promise.all([decode(parent,'EX2'),decode(after,'EX3')])
  const {native,reference,change,cover,alerts}=evidence
  const proof=native.proof
  const info=audit(b,after.signature,evidence)
  for(const pack of [parent,after]){
    const doc=structuredClone(pack.doc)
    delete doc.handoffs[0].holdTrack
    need(same(doc,source.doc)&&pack.hashes.size===source.hashes.size&&
      [...pack.hashes].every(([k,v])=>k==='project.director'||source.hashes.get(k)===v),'修改了交接轨以外的内容')
  }
  const {schema,control,shoulder,keys,...rest}=b
  const {schema:old,keys:base,...prior}=a
  need(schema==='cine/clavicle@1'&&old==='cine/swivel@1'&&same(rest,prior)&&same(keys.length,base.length)&&
    control===parent.signature&&shoulder===proof.plan&&proof.mode==='native'&&
    same(proof.ex2,reference.original)&&same(proof.ex3,reference.candidate)&&
    proof.ex2.copy===control&&same(proof.ex3,evidence.report.receipt)&&reference.plan===shoulder&&
    change.original===control&&change.candidate===after.signature&&
    change.originalMesh===proof.ex2.files['mesh.gz']&&change.candidateMesh===proof.ex3.files['mesh.gz'],
    '肩带跟随数据与原件不一致')
  const changed=[]
  for(const [i,key] of keys.entries()){
    if(same(key,base[i]))continue
    const {give:arm,...whole}=key,{give:input,...start}=base[i]
    need(same(whole,start)&&arm.lift&&key.tick>info.cut&&input.active&&Number.isFinite(input.radians)&&
      Object.keys(input).every(k=>['nextAq','nextBq','nextB'].includes(k)||same(input[k],arm[k])),
      '改动了交接时刻、道具或接收方')
    changed.push(key.tick)
  }
  need(changed.length&&same(changed,proof.changed)&&same(changed,reference.keys)&&
    [change.maxInactiveMm,change.maxQuietMm,change.maxPropMm].every(small),'修改超出已核对的帧或手部')
  const giver=evidence.report.summary.roles.giver
  let skin=0
  for(let t=0;t<info.frames;t++){
    const p=reference.rows[t],d=change.rows[t],expected=changed.includes(t)?[giver]:[]
    const h=evidence.report.rows[t].hands[giver],sample=proof.data.ex3
    need(p.tick===t&&d.tick===t&&same(p.active,expected)&&same(d.active,expected)&&
      p.ownerSame&&p.scaleSame&&!p.unexpectedHands.length&&[p.propMm,p.propDeg,p.wristShiftMm,p.wristTurnDeg,
        p.targetErrorMm,Math.abs(h.bendDeg-sample.bend[t]),Math.abs(h.relativeDeg-sample.wristRelativeStep[t])].every(small),
      '动作与实测不匹配，帧 '+t)
    for(const key of ['clavicleMm','wristMm','wristDeg','otherMm','otherDeg','receiverMm','receiverDeg','palmMm']){
      need(small(proof.data.change[key][t]),'计划外的骨骼或掌垫变化')
    }
    skin=Math.max(skin,d.maximumMm[giver])
  }
  const {first,last}=cover.trial.caps
  for(const [k,receipt] of [['trial',proof.ex3],['previous',proof.ex2]]){
    const r=cover[k]
    need(same(r.receipt,receipt)&&r.caps.first===first&&r.caps.last===last&&r.skipped===0&&
      r.marks>0&&[r.markMM,r.jointMM,r.jointDeg].every(small),'实测前臂和工程不匹配')
    let count=0
    for(const [name,v] of Object.entries(r.checks)){
      if(['elbowJoin','wristJoin'].includes(name))continue
      need(!v.crossed&&!v.unresolved,'前臂与非相邻部分接触，需复检')
      count+=v.comparisons
    }
    need(count===(last-first+1)*42,'缺少前臂实测')
  }
  need(changed.every(t=>t>=first&&t<=last)&&alerts.every(r=>changed.includes(r.tick)&&
    ['wristJoin','elbowJoin'].includes(r.kind)),'未覆盖的肩带变化')
  return {...info,skin,first,last,lift:changed}
}

export async function openReview(input,seal){
  const copy=structuredClone(input),trusted=structuredClone(seal)
  const packs=await Promise.all(tags.map(k=>readPack(copy[k])))
  need(packs.every((p,i)=>p.signature===trusted[tags[i]])&&await sha(bytesOf(copy.evidence))===trusted.evidence,
    '试拍文件或实测资料已变')
  const info=await inspect(packs,copy.evidence)
  let log=[0],index=0,pending
  const head=()=>packs[log[index]]
  return {
    get info(){return structuredClone(info)},
    get current(){return head().bytes.slice()},
    get selected(){return tags[log[index]]},
    get canUndo(){return index>0},
    get canRedo(){return index+1<log.length},
    preview(action){
      const next=action==='undo'?log[index-1]:action==='redo'?log[index+1]:tags.indexOf(action)
      need(tags[next]&&next!==log[index],'操作不可用')
      pending={action,index:next,token:crypto.randomUUID(),base:head().signature,target:packs[next].signature}
      return {...pending}
    },
    cancel(token){need(pending&&pending.token===token,'预览已过期');pending=null},
    commit(bytes,choice){
      need(pending&&matches(bytes,head().bytes)&&choice?.confirm===true&&
        Object.entries(pending).every(([k,v])=>choice[k]===v),'确认已过期或当前文件不同')
      if(pending.action==='undo')index--
      else if(pending.action==='redo')index++
      else{log=log.slice(0,index+1);log.push(pending.index);index++}
      pending=null
      return head().bytes.slice()
    },
    reopen(bytes){
      const i=packs.findIndex(p=>matches(bytes,p.bytes))
      need(i>=0,'文件与当前作品或方案不符')
      pending=null
      log=i?[0,i]:[0]
      index=log.length-1
    }
  }
}
