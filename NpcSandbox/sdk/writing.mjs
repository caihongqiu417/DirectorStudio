// 这里只看剧本。谁答了问题可以从演员编号检查，答得对不对交给读稿人结合设定判断。
export const lineKey=s=>s.replace(/[\s\p{P}]/gu,'')

export function reviewNotes(beats,cast){
  const name=id=>cast.find(p=>p.id===id)?.name
  const notes=[]
  for(const [i,b] of beats.entries()){
    if(!/[?？]$/.test(b.text))continue
    const next=beats.slice(i+1).find(c=>c.text)
    if(next&&(next.actor!==b.target||next.target!==b.actor))
      notes.push('第'+(i+1)+'拍'+name(b.actor)+'问'+name(b.target)+'，核对答话人和听者')
  }
  return notes.join('。')
}

// Compare the draft with the brief, never quote an invented relationship
// back to the writer. Names alone do not count as covering a fact.
export function coverageNotes(story,beats,cast){
  const simplify=s=>cast.reduce((a,p)=>a.replaceAll(p.name,''),lineKey(s))
  const spoken=beats.map(b=>simplify(b.text))
  const notes=[]
  for(const line of story.split(/[，,。！!？?；;\n]/)){
    const key=simplify(line)
    if(key.length<4||line.length>65)continue
    const terms=Array.from({length:key.length-1},(_,i)=>key.slice(i,i+2))
    if(!terms.some(t=>spoken.some(s=>s.includes(t))))notes.push(line.trim())
  }
  return notes.length?'初稿可能漏演了这些原设片段，逐项核对其发生顺序。'+notes.slice(0,8).join('。'):''
}

// 一对人还在来回说话时，省掉机械重复的句首称呼。换了听者、单独喊人、导演原话都保留。
export function trimAddresses(beats,cast,pins){
  const named=new Set()
  for(const [i,b] of beats.entries()){
    const actor=cast.find(p=>p.id===b.actor).name
    if(pins[i]?.text===undefined&&b.text.startsWith(actor)&&/^[,，]/.test(b.text.slice(actor.length))){
      const line=b.text.slice(actor.length+1).trimStart()
      if(lineKey(line).length>=2)b.text=line
    }
    const prev=beats[i-1]
    if(prev&&!(prev.actor===b.actor&&prev.target===b.target||prev.actor===b.target&&prev.target===b.actor))named.clear()
    const name=cast.find(p=>p.id===b.target).name
    if(!b.text.startsWith(name))continue
    const after=b.text.slice(name.length)
    if(!/^[,，]/.test(after))continue
    const line=after.slice(1).trimStart()
    const answering=prev?.actor===b.target&&prev.target===b.actor
    if((named.has(b.target)||answering)&&pins[i]?.text===undefined&&lineKey(line).length>=2)b.text=line
    named.add(b.target)
  }
}

// 只在确实漏人时才限制重排。保住每位现有角色的一次贡献，先把被漏掉的人放在问他的那句之后。
// 返回的新安排只约束下一次写作，决不把现成台词挪给另一位演员。
function fillMissingRoles(beats,cast,pins){
  const covered=new Set(pins.filter(Boolean).map(p=>p.actor))
  const keep=new Map(),free=[]
  for(const [i,b] of beats.entries()){
    if(pins[i])continue
    if(!covered.has(b.actor)&&(b.text||!['listen','speak'].includes(b.action))){
      covered.add(b.actor)
      keep.set(i,b.actor)
    }else free.push(i)
  }
  const missing=cast.filter(p=>!covered.has(p.id))
  if(!missing.length||!free.length)return
  const notes=[]
  for(const {id,name} of missing){
    if(!free.length)break
    const follows=free.filter(i=>beats[i-1]?.target===id)
    const i=follows.find(i=>/[?？]$/.test(beats[i-1].text))??follows[0]??free[0]
    free.splice(free.indexOf(i),1)
    keep.set(i,id)
    notes.push('第'+(i+1)+'拍让'+name+'说出能改变局面的信息或采取行动')
  }
  return {actors:keep,issue:'漏了角色的贡献。'+notes.join('。')}
}

export function dialogueIssue(beats,cast,pins,group){
  const solo=new Set(beats.map(b=>b.actor)).size===1
  // 兼容旧六镜的旁听角色，但整场没有出现在任何一端的演员仍需补排。
  const absent=cast.some(p=>!beats.some(b=>b.actor===p.id||b.target===p.id))
  if(group||solo||absent){
    const repair=fillMissingRoles(beats,cast,pins)
    if(repair)return repair
  }
  for(const [i,b] of beats.entries()){
    const key=lineKey(b.text)
    const unlocked=pins[i]?.text===undefined
    if(group&&unlocked&&b.action==='speak'&&(!key||/^(我|你|他|她|这|那|可是|但是|因为|所以|然后|要不)(…+|\.{3,})$/.test(b.text)))
      return {issue:'第'+(i+1)+'拍只说了半句，请补出具体的事'}
    if(key.length>=4&&beats.slice(0,i).some((prev,j)=>(unlocked||pins[j]?.text===undefined)&&
      prev.actor===b.actor&&lineKey(prev.text)===key))
      return {issue:'重复了整句台词“'+b.text+'”'}
  }
}
