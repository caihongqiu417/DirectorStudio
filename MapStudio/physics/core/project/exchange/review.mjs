import {readPack,bytesOf,sha} from '../pack.mjs'
import {readExchange} from './index.mjs'
const need=(v,m)=>{if(!v)throw Error(m)}
const hash=async o=>sha(bytesOf(o))
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const exact=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i])
const finite=x=>Number.isFinite(x)&&x>=0
const small=x=>finite(x)&&x<.001
const pairs=Array.from({length:5},(_,i)=>Array.from({length:4-i},(_,j)=>i+'-'+(i+j+1))).flat()

// The host provides the immutable review receipt independently of the open project.
// Validate the measurement at each tick, not just the aggregate at the transfer.
export function audit(track,after,observed){
  const {compare:c,report:r,drift:d,history:h}=observed
  const n=track.duration,g=track.link,cut=g.frame
  need(d.originalMesh===c.original.files['mesh.gz']&&d.candidateMesh===c.candidate.files['mesh.gz']&&
    c.original.copy===track.source&&c.original.files['world.json']===track.world&&
    c.original.files['states.json']===track.states&&c.candidate.copy===after&&
    same(c.candidate,r.receipt)&&d.original===track.source&&d.candidate===after&&
    c.original.files['digits.bin']===c.candidate.files['digits.bin']&&c.plan===track.plan,
    '实测和这对作品不匹配')
  need(r.schema==='cine/exchange-audit@1'&&r.receipt.duration===n&&r.receipt.fps===track.fps&&
    r.receipt.frame===cut&&r.rows.length===n&&c.rows.length===n&&d.rows.length===n&&
    r.swept.length===n-1&&r.swept.every(v=>Object.keys(v).length===0),'相邻帧有交叉、未决或缺测')
  const s=r.summary
  need(s.reportFrame===cut&&s.frameStats.unresolved===0&&s.sweepStats.unresolved===0&&
    !Object.keys(s.frameStats.cross).length&&!Object.keys(s.sweepStats.cross).length,
    '检出交叉或未决')
  need(c.propChanged.length===0&&c.ownerChanged.length===0&&c.unexpectedHands.length===0&&
    small(d.maxInactiveMm)&&small(d.maxQuietMm)&&small(d.maxPropMm),'发生计划外的动作或物件变化')
  const role=s.roles,order=s.handOrder
  for(const k of ['giver','receiver'])need(same(order[role[k]],[g[k],g[k+'Hand']]),'握持手与轨道不符')
  const keys=new Map(track.keys.map(k=>[k.tick,k]))
  need(same(c.keys,[...keys.keys()])&&h.count===n&&h.stages.length===n+12&&h.status.length===h.stages.length&&
    same(h.stages.slice(0,12),['open','remove','undo','redo','restore','timing','restore time','moved',
      'restore position','damaged','restore data','reopen']),'缺少播放器重开或撤销记录')
  const ok='已应用双臂避让'
  need(same(h.status.slice(0,12),[ok,'',ok,'',ok,'交接已变化，请重新采样',ok,'走位已变化，请重新采样',
    ok,'修正轨道损坏，保留原动作',ok,ok]),'失效保护、重开或撤销没有得到预期动作')
  let closest=Infinity,highest=0
  for(let t=0;t<n;t++){
    const u=r.rows[t],v=c.rows[t],a=d.rows[t],p=keys.get(t)
    const active=[]
    if(p?.give.active)active.push(role.giver)
    if(p?.take.active)active.push(role.receiver)
    active.sort((x,y)=>x-y)
    need(u.tick===t&&v.tick===t&&a.tick===t&&same(v.active,active)&&same(a.active,active)&&v.ownerSame&&v.scaleSame&&
      v.unexpectedHands.length===0&&small(v.propMm)&&small(v.propDeg)&&small(v.targetErrorMm)&&small(v.wristTurnDeg)&&
      (p||v.worldSame)&&a.inactiveMm.length===5&&a.inactiveMm.every((x,i)=>active.includes(i)?x===null:small(x)),
      '第 '+t+' 帧手臂、道具或未改网格有偏移')
    need(h.stages[12+t]==='evaluate'&&h.status[12+t]===(p?'已应用双臂避让':''),'播放器没有应用对应修正')
    const at=t<cut?'giver':'receiver'
    need(u.owner===g[at]&&u.reachable&&u.hands.length===4&&u.hands.every(h=>finite(h.padMm)&&finite(h.skinMm))&&
      Object.keys(u.hits).length===0&&pairs.every(id=>finite(u.distances[id])&&u.distances[id]>0),
      '第 '+t+' 帧交接丢失或实际网格相交')
    const mm=u.hands[role[at]].skinMm
    need(mm<=1.5&&Math.abs(mm-u.distances[role[at]+'-4'])<.001,'第 '+t+' 帧持有手脱离了道具')
    closest=Math.min(closest,...pairs.map(id=>u.distances[id]))
    highest=Math.max(highest,mm)
  }
  return {cut,frames:n,closest,highest,changed:[...keys.keys()],lock:s.receiver.peak.lockMm.value,
    travel:s.receiver.peak.travelMm.value,receiver:r.rows[cut].hands[role.receiver],giver:r.rows[cut].hands[role.giver]}
}

export async function prepareReview(input,control){
  const data=structuredClone(input)
  const seal=structuredClone(control)
  const before=await readPack(data.original),after=await readPack(data.candidate)
  need(before.signature===seal.original&&after.signature===seal.candidate&&await hash(data.evidence)===seal.evidence,
    '试拍记录已变，不能套用')
  const track=await readExchange(after.doc)
  need(track.source===before.signature&&track.plan===seal.plan,'原工程不匹配')
  const reverted=structuredClone(after.doc)
  delete reverted.handoffs[0].holdTrack
  need(same(before.doc,reverted)&&before.hashes.size===after.hashes.size&&[...before.hashes].every(([k,v])=>
    k==='project.director'||after.hashes.get(k)===v),'交接轨道以外的内容有变化')
  const info=audit(track,after.signature,data.evidence)
  let head=before,saved=false,pending=null
  function verify(b){
    need(b instanceof Uint8Array&&exact(head.bytes,b),'当前文件有变化，请重新打开')
  }
  return {
    get info(){return structuredClone(info)},
    get active(){return head===after},
    get accepted(){return saved},
    get current(){return head.bytes.slice()},
    preview(){
      const mode=head===after?'undo':saved?'redo':'edit'
      pending={token:crypto.randomUUID(),mode,base:head.signature,target:(head===after?before:after).signature}
      return {...pending}
    },
    cancel(token){
      need(token===pending?.token&&!!pending,'预览已过期')
      pending=null
    },
    commit(bytes,consent){
      verify(bytes)
      need(pending&&consent?.confirm===true&&consent.token===pending.token&&consent.mode===pending.mode&&
        consent.base===head.signature&&consent.target===pending.target,'需要确认当前预览')
      pending=null
      head=head===before?after:before
      saved=true
      return head.bytes.slice()
    },
    reopen(bytes){
      need(bytes instanceof Uint8Array,'请选择本地作品')
      if(exact(bytes,after.bytes)){head=after;saved=true}
      else if(exact(bytes,before.bytes)){head=before;saved=false}
      else throw Error('无法匹配此走位、道具或版本')
      pending=null
    }
  }
}
