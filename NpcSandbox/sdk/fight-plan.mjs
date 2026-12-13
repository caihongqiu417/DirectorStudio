// An authored shot is an instruction. The model only gets the open choices.
// Actor/target pairs are constrained by the roster, never by a demo name.
const record=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const choices=values=>({type:'string',enum:values})
const brief={type:'string',maxLength:18}
const results=['miss','block','hit']
export async function planFight(spec,{generate,signal,scriptReview,reference,background,cleanLine}){
  const {cast,skills,shotCount:n}=spec
  const shots=Array.from({length:n},(_,i)=>'shot'+(i+1))
  const pins=shots.map((_,i)=>spec.pins.find(p=>p.shot===i+1))
  const directions=shots.map((_,i)=>spec.directions?.find(d=>d.shot===i+1))
  const locked=pins.every(p=>p?.target&&p.text!==undefined)
  if(!skills.length&&pins.some(p=>!p))throw Error('请导入至少一个可用技能，或逐镜指定动作')
  const opposed=(a,b)=>a.team!==b.team
  const castById=new Map(cast.map(c=>[c.id,c]))
  // Default to silent movement. Only leave space for a challenge, a change
  // of tactics and a counter. An author can still write a line at any beat.
  const calls=new Set([1,Math.floor(n*.46),...(n>=9?[n-3]:[])])
  const layout=Object.fromEntries(shots.map((key,i)=>{
    const pin=pins[i],fixed=directions[i],spell=!pin||skills.includes(pin.action)
    const pairs=cast.flatMap(a=>cast.filter(b=>a!==b&&(!pin||pin.actor===a.id)
      &&(!pin?.target||pin.target===b.id)&&(!spell||opposed(a,b))).map(b=>a.id+'>'+b.id))
    if(!pairs.length)throw Error('第 '+(i+1)+' 镜的技能需要指定敌方目标')
    return [key,record({
      pair:choices(pairs),action:choices(pin?[pin.action]:skills),
      ...(spell?{result:choices(fixed?[fixed.result]:results),
        movement:choices(fixed?.leap!=null?[fixed.leap?'leap':'ground']:['ground','leap'])}:{}),
      ...(pin?.text===undefined&&(calls.has(i)||pin?.intent||pin?.action==='speak')?{text:brief}:{})
    })]
  }))
  let value={},model='分镜指定'
  if(!locked){
    const schema=record({turn:{type:'string',maxLength:42},...layout})
    const messages=[{role:'system',content:[
      '你编一段有因果的多人玄幻战斗动画。先在 turn 写清谁发现了什么弱点、如何取胜或僵持。然后按原设顺序编排 '+n+' 镜。',
      'pair 是出手者编号>对手编号。交锋从第一镜开始，每个人都主动出手。先有人进攻，再让对手拆招或同伴救场，借上次落空换目标，最后一镜让观众看清胜负。结局以原设为准。',
      '同一人以自己的招式为主。result 表示这次行动的结果，miss 对手闪开，block 挡住，hit 击中。遇到 wardBy 护身先格挡，击中护阵者才能切断灵线。movement 平地用 ground，关键扑击用 leap，别连续腾空。',
      'text 是出手者此刻喊出的中文短句。最多十二个字，只在提醒同伴、诱敌、发现破绽时开口。说具体的人或物和动作。不要自报姓名、念招名、旁白、比喻或解说。可以填空字符串，玩家要求无对白时必须全空。'
    ].join('\n')},{role:'user',content:[
      '演员 '+JSON.stringify(cast.map(({id,name,role,team,wardBy})=>({id,name,role,team,wardBy}))),
      '可用招式 '+JSON.stringify(skills.map(id=>[id,spec.library.find(s=>s.id===id)?.name??id])),
      reference&&'画面观察 '+reference,background&&'上场背景 '+background,spec.history&&'已经发生 '+spec.history,
      spec.pins.length?'指定拍次 '+JSON.stringify(spec.pins):'',
      '本次要求 '+spec.story,spec.intervention
    ].filter(Boolean).join('\n')}]
    signal?.throwIfAborted()
    ;({value,model}=await generate({schema,messages,signal}))
  }
  const beats=shots.map((key,i)=>{
    const p=pins[i],fixed=directions[i],fields=layout[key].properties
    const row=locked?{pair:p.actor+'>'+p.target,action:p.action}:value?.[key]
    const spell=skills.includes(row?.action)
    for(const [k,f] of Object.entries(fields)){
      if(locked&&['movement','result'].includes(k))continue
      if(f.enum&&!f.enum.includes(row?.[k]))throw Error('第 '+(i+1)+' 镜模型给出了无效的 '+k)
    }
    const [actor,target]=row.pair.split('>')
    const text=p?.text??(fields.text?cleanLine(row.text,cast,actor,target):'')
    const beat={actor,target,action:spell?'skill':row.action,skill:spell?row.action:'',text,attitude:'firm'}
    if(spell)Object.assign(beat,{result:fixed?.result??row.result??'unknown',
      leap:fixed?.leap??(row.movement==='leap'),side:fixed?.side??(i%2?-1:1)})
    return beat
  })
  // Repair missing participants using a silent intermediate beat only. Keep
  // the final decision, requested shots and every spoken line unchanged.
  const count=id=>beats.filter(b=>b.actor===id).length
  for(const member of cast){
    if(count(member.id))continue
    const spares=beats.filter((b,i)=>i<n-1&&!pins[i]&&!directions[i]&&!b.text&&count(b.actor)>1)
    const spare=spares.find(b=>castById.get(b.actor).team===member.team)??spares[0]
    if(spare){
      if(castById.get(spare.target).team===member.team)spare.target=spare.actor
      spare.actor=member.id
    }
  }
  // Keep the decisive take. Give the preceding repeated attack a different
  // entry and let the other actor defend before giving ground.
  for(let i=n-2;i>=0;--i){
    const b=beats[i],next=beats[i+1]
    if(!b.skill||!next.skill||pins[i]||directions[i])continue
    if(b.leap&&next.leap)b.leap=false
    if(b.actor!==next.actor||b.target!==next.target||b.skill!==next.skill||b.result!==next.result)continue
    const previous=beats.slice(0,i).findLast(q=>q.actor===b.actor&&q.skill&&q.skill!==b.skill)
    b.skill=previous?.skill??skills.find(s=>s!==b.skill)??b.skill
    b.result=b.result==='hit'?'block':'miss'
    b.side=-next.side
  }
  const speaking=beats.flatMap((b,i)=>b.text&&!pins[i]?[i]:[])
  if(scriptReview&&speaking.length){
    signal?.throwIfAborted()
    const who=id=>castById.get(id).name
    const schema=record(Object.fromEntries(speaking.map(i=>[shots[i],brief])))
    const notes=beats.map((b,i)=>shots[i]+' '+who(b.actor)+' → '+who(b.target)+' '+
      ({miss:'被闪开',block:'被挡住',hit:'打中'}[b.result]||b.action)+
      (speaking.includes(i)?'。由'+who(b.actor)+'开口，身份和目的为'+castById.get(b.actor).role+'，这句话的意思是“'+b.text+'”。':''))
    const {value:lines}=await generate({signal,schema,messages:[
      {role:'system',content:'按镜头写可以直接配音的中文短句。指定谁开口就用谁的口吻。说给场上的另一个人听，提醒他躲开危险、引他来追、让他丢下自己先走，或按原意挑衅。让听众能听懂话中的具体打算。每句四到十二个字，像人在急得大喊，带标点。禁用两字口令、招式名、动作描写、复述胜负。没必要说就填空字符串。'},
      {role:'user',content:[JSON.stringify(cast.map(({name,role,team})=>({name,role,team}))),reference,spec.story,spec.intervention,...notes].filter(Boolean).join('\n')}
    ]})
    const compact=s=>s.replace(/[\s\p{P}]/gu,'')
    const said=new Set(beats.filter((b,i)=>pins[i]&&b.text).map(b=>compact(b.text)))
    for(const i of speaking){
      const b=beats[i],s=cleanLine(lines[shots[i]],cast,b.actor,b.target)
      const key=compact(s)
      const self=s.startsWith(who(b.actor))&&/^[，,、！!？?\s]/u.test(s.slice(who(b.actor).length))
      b.text=key.length>2&&!self&&!said.has(key)?s:''
      said.add(key)
    }
  }
  for(const [i,b] of beats.entries()){
    if(!b.skill)continue
    const fixed=directions[i]
    b.down=fixed?.down??(b.result==='hit'&&i>=n-3&&!beats.slice(i+1).some(q=>[q.actor,q.target].includes(b.target)))
  }
  return {beats,model}
}
