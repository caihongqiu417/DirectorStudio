import {randomInt,randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'

export function blindStudy(dir){
  const sessions=new Map()
  async function open(){
    const trials=JSON.parse(await readFile(join(dir,'blind-manifest.json'),'utf8'))
    for(let i=trials.length-1;i>0;i--){
      const j=randomInt(i+1)
      ;[trials[i],trials[j]]=[trials[j],trials[i]]
    }
    // Suppress names, file duration and expected answer in the public manifest.
    const id=randomUUID()
    const rows=trials.map(item=>({...item,flip:!!randomInt(2),token:randomUUID()}))
    for(const [key,session] of sessions)if(Date.now()-session.at>24*3600_000)sessions.delete(key)
    if(sessions.size>=100)sessions.delete(sessions.keys().next().value)
    sessions.set(id,{at:Date.now(),rows})
    return {session:id,trials:rows.map(r=>({token:r.token,question:r.question}))}
  }
  async function clip(id,token,side){
    const row=sessions.get(id)?.rows.find(r=>r.token===token)
    if(!row||!['A','B'].includes(side))throw Error('本次试听已失效')
    const name=(side==='A')!==row.flip?row.a:row.b
    return readFile(join(dir,name+'.blind.wav'))
  }
  function score(id,responses){
    const session=sessions.get(id)
    if(!session||!Array.isArray(responses)||responses.length!==session.rows.length)throw Error('请完成本轮试听')
    const rows=session.rows.map((r,i)=>{
      const a=responses[i]
      if(!a||a.token!==r.token||!['A','B','same','unsure'].includes(a.choice)||
        ![a.heardA,a.heardB].every(v=>Number.isFinite(v)&&v>=2.9))throw Error('请先试听两版，再选择')
      const expected=r.answer==='same'?'same':(r.answer==='a')!==r.flip?'A':'B'
      return {question:r.question,source:r.family,study:r.study,clipA:r.flip?r.b:r.a,clipB:r.flip?r.a:r.b,
        choice:a.choice,expected,matched:a.choice===expected,heardA:a.heardA,heardB:a.heardB}
    })
    return {format:'avcheck/listening-response@1',session:id,completedAt:new Date().toISOString(),trials:rows}
  }
  return {open,clip,score}
}
