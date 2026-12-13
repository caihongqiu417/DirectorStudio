import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import {sha,readPack} from '../pack.mjs'
import {newCopy,undoCopy} from './candidate.mjs'

const root=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project/early')
const [refined,output]=process.argv.slice(2)
assert(/^refine-[\w-]+$/.test(refined)&&/^candidate-[\w-]+$/.test(output))
const report=JSON.parse(await readFile(join(root,refined,'measures.json'),'utf8'))
const write=(file,data)=>writeFile(join(root,output,file),data,{flag:'wx'})
for (const [label,records] of Object.entries(report)){
  assert(/^early\d+$/.test(label))
  const file=join(root,refined,label+'.directorpack')
  const input=await readFile(file)
  const pack=await readPack(input)
  const [cue]=pack.doc.handoffs
  const edits=[]
  for(const rows of Object.values(Object.groupBy(records,x=>x.task.group))){
    // The clearance target only applies at observed crossings. Do not open up
    // nearby portions of an otherwise stable grip.
    const feasible=rows.filter(({task,rows})=>task.key&&rows.every(p=>
      !p.pairs&&(!task.hits.includes(p.tick)||p.gapMm>=.25)))
    assert(feasible.length,'No verified local solution, keep this take unchanged')
    const cost=r=>Math.max(...r.rows.map(p=>p.wristDeg+p.relativeDeg+.2*p.propMm+.05*p.elbowMm))
    const {task}=feasible.sort((a,b)=>cost(a)-cost(b))[0]
    edits.push({actor:task.actor,side:task.side,cueId:cue.id,key:task.key})
  }
  const plan={source:pack.signature,edits}
  const bytes=await newCopy(input,plan)
  plan.copy=await sha(bytes)
  assert.deepEqual(Buffer.from(await undoCopy(bytes,input,plan)),input)
  await assert.rejects(undoCopy(input,input,plan))
  await assert.rejects(newCopy(bytes,plan))
  assert.deepEqual(await readFile(file),input)
  await write(label+'.directorpack',bytes)
  await write(label+'.plan.json',JSON.stringify(plan,null,2))
  console.log(label,edits.map(e=>[e.actor,e.key.weight,e.key.joints[0].degrees]))
}
