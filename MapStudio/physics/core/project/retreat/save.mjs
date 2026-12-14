import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {readPack,sha} from '../pack.mjs'
import {previewRetreat,trialCopy,undoRetreat} from './retreat.mjs'

const base=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const area=join(base,'retreat')
const read=async file=>JSON.parse(await readFile(file,'utf8'))
const scan=process.argv[2]
assert(/^refined-[\w-]+$/.test(scan))
const input=join(area,scan)
const {inputs}=await read(join(input,'run.json'))
const candidates=await read(join(input,'scores.json'))
const out=await mkdtemp(join(area,'copy-'))
const result={}
console.log(out)
for(const [k,folder,verified] of [['0','copy-EfARAE','audit-qw1otwbf'],['1','copy-f5VPzp','audit-yl7h4_mg']]){
  const bytes=await readFile(join(base,'handle',folder,k+'.directorpack'))
  const inputPack=await readPack(bytes)
  const source=inputPack.signature
  const control=await read(join(base,'handle',verified,k+'.json'))
  assert(control.clear&&control.copy===source&&inputs[k].copy===source)
  assert.equal(inputs[k].steps,await sha(await readFile(join(input,k+'.steps.jsonl'))))
  const planBytes=await readFile(join(input,k+'.plan.json'))
  assert.equal(inputs[k].plan,await sha(planBytes))
  const {trials}=JSON.parse(planBytes)
  const {doc}=inputPack
  const [cue]=doc.handoffs
  const reference=control.rows.slice(cue.frame,cue.carryEnd).map(a=>a.before.find(h=>
    h.actor===cue.receiver&&h.side===cue.receiverHand))
  const peak=reference.reduce((b,h,i)=>h.relative>reference[b].relative?i:b,0)
  const subset=[peak-1,peak,peak+1]
  const max=(rows,field)=>Math.max(...rows.map(x=>x[field]))
  const feasible=trials.filter(t=>{
    if(t.tag==='raw')return false
    const rows=candidates[k][t.tag]
    return subset.every(j=>['bend','world','relative'].every(f=>rows[j][f]<reference[j][f]))&&
      max(rows,'world')<=max(reference,'world')&&max(rows,'relative')<=max(reference,'relative')&&
      max(rows,'elbow')<=max(reference,'elbowStepMm')&&max(rows,'wrist')<=max(reference,'wristStepMm')
  })
  const score=t=>t.other.length*1000+subset.reduce((s,j)=>s+candidates[k][t.tag][j].bend+
      candidates[k][t.tag][j].relative+candidates[k][t.tag][j].world,0)
  const choice=feasible.sort((a,b)=>score(a)-score(b))[0]
  assert(choice,'No trial passed all motion checks')
  const edit={cueId:cue.id,actor:cue.receiver,side:cue.receiverHand,keys:choice.other}
  const packed=await trialCopy(bytes,{source,edit})
  const {doc:opened,signature:copy}=await readPack(packed)
  assert.deepEqual(previewRetreat(doc,edit),opened)
  const back=structuredClone(opened)
  back.actors.find(a=>a.id===cue.receiver).poses.splice(-edit.keys.length)
  assert.deepEqual(back,doc)
  assert.deepEqual(Buffer.from(await undoRetreat(packed,bytes,{source,copy})),bytes)
  result[k]={source,copy,edit,scan,tag:choice.tag,guide:control.source,
    frame:cue.frame,peak:cue.frame+peak,subset:subset.map(j=>j+cue.frame),feasible:feasible.map(t=>t.tag)}
  await writeFile(join(out,k+'.directorpack'),packed,{flag:'wx'})
  console.log(k,choice.tag,edit.keys.length,copy)
}
await writeFile(join(out,'report.json'),JSON.stringify(result),{flag:'wx'})
