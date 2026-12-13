import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {z} from 'zod'
import {assess,type Goal} from './assess.js'
import {voiceSchema,type Take,type Voice} from './index.js'
import {output} from './fixture.js'
export type Brief={id:string;intent:string;also:string;goal:Goal;patch:Partial<Voice>}
export function prompts(trials:Brief[]) {
  return trials.flatMap(t=>[t.intent,t.also]).map((text,i)=>({id:'q'+String(i+1).padStart(2,'0'),text}))
}
/** 一个意图两种说法。模型只收到 prompts，交回 id -> 字段补丁。 */
export function grade(trials:Brief[],take:Take,base:Voice,submission:unknown) {
  const rows=z.record(z.string(),z.unknown()).parse(submission)
  const patchSchema=voiceSchema.partial()
  const questions=prompts(trials)
  const results=questions.map(({id,text},i)=>{
    const goal=trials[Math.floor(i/2)].goal
    if (!Object.hasOwn(rows,id)) return {id,text,pass:false,error:'漏答'}
    const patch=patchSchema.safeParse(rows[id])
    if (!patch.success) return {id,text,pass:false,error:'未知字段或超出取值范围'}
    return {id,text,...assess(goal,take,base,{...base,...patch.data})}
  })
  const unknownIds=Object.keys(rows).filter(k=>!questions.some(q=>q.id===k))
  return {passed:results.filter(r=>r.pass).length,total:results.length,unknownIds,results}
}
if(process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) {
  if (!process.argv[2]) throw Error('请指定回答文件，例如 evaluation-template.json')
  const book=JSON.parse(await readFile(new URL('listening.json',import.meta.url),'utf8'))
  const {take}=JSON.parse(await readFile(join(output,'report.json'),'utf8'))
  const result=grade(book.trials,take,book.voice,JSON.parse(await readFile(process.argv[2],'utf8')))
  await writeFile(join(output,'submission-result.json'),JSON.stringify(result,null,2))
  console.log(result.passed+'/'+result.total,'多余题号',result.unknownIds,'详见 submission-result.json')
  if (result.passed!==result.total || result.unknownIds.length) process.exitCode=1
}
