// Host supplies bytes and approved edits. No filenames in a plan are followed.
import {zipSync} from 'fflate'

const check=(ok,why)=>{if(!ok)throw new Error(why)}
export function preview(doc,edits) {
  const updated=structuredClone(doc)
  const ids=new Set(updated.actors.flatMap(a=>(a.poses??[]).map(p=>p.id)))
  for (const {actor,side,cueId,key} of edits) {
    const subject=updated.actors.find(a=>a.id===actor)
    const cue=updated.handoffs.find(h=>h.id===cueId)
    check(subject&&cue&&(['giver','receiver'].some(role=>cue[role]===actor&&cue[role+'Hand']===side)),
          '演员与交接手不匹配')
    check(['Left','Right'].includes(side)&&key.joints?.length===1&&key.joints[0].joint===side+'Hand',
          '只接收单个手腕姿势')
    check(!ids.has(key.id)&&/^[a-f0-9]{32}$/.test(key.id),'姿势编号无效或重复')
    const {start,fadeIn,hold,fadeOut,weight}=key
    check([start,fadeIn,hold,fadeOut].every(Number.isSafeInteger)&&start>=cue.carryStart&&
      fadeIn>=0&&hold>=1&&fadeOut>=1&&start+fadeIn+hold+fadeOut-1<=cue.frame&&
      Number.isFinite(weight)&&weight>0&&weight<=1,'避免改变交接帧或之后的动作')
    const j=key.joints[0]
    check(j.delayFrames===0&&j.curve?.length===0&&['x','y','z'].every(c=>Number.isFinite(j.degrees[c])),
          '需要有效的手腕转角和标准缓动')
    ids.add(key.id)
    ;(subject.poses??=[]).push(structuredClone(key))
  }
  return updated
}

// Call on explicit acceptance only. The original byte buffer is the undo snapshot.
export async function newCopy(original,plan) {
  const {readPack,bytesOf,sha}=await import('../pack.mjs')
  const input=await readPack(original)
  check(input.signature===plan.source,'采样后原作品发生变化')
  const output=preview(input.doc,plan.edits)
  const files={...input.parts,'project.director':bytesOf(output)}
  delete files['package.sha256']
  const rows=[]
  for(const [name,bytes] of Object.entries(files))rows.push(await sha(bytes)+'  '+name+'\n')
  files['package.sha256']=new TextEncoder().encode(rows.join(''))
  const bytes=zipSync(files,{level:4,mtime:new Date(2000,0,1)})
  const saved=await readPack(bytes)
  for(const [name,sum] of input.hashes)if(name!=='project.director')
    check(saved.hashes.get(name)===sum,'有附件发生变化')
  return bytes
}
export async function undoCopy(current,original,{source,copy}){
  const {sha}=await import('../pack.mjs')
  check(await sha(current)===copy&&await sha(original)===source,'撤销前请先保留后续改编')
  return new Uint8Array(original)
}
