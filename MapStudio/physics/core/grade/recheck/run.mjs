import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createSession} from '../../../index.mjs'
import {edited} from '../../studio/edit.mjs'
import {suggestRoute} from './index.mjs'
import {replay,compare,hash} from './replay.mjs'

const [input,out,...args]=process.argv.slice(2)
if(!input||!out)throw Error('请指定带原始步态的已贴坡工程和独立输出目录')
const [reference=.75,opposite=-.30,alternate=.40,step=.08,band=.06]=args.map(Number)
assert.ok([reference,opposite,alternate,step,band].every(Number.isFinite)&&step>0&&band>0)
const load=async file=>JSON.parse(await readFile(file,'utf8'))
const source=await load(input)
const actor=source.metadata?.grade?.id
assert.ok(actor&&source.metadata.levelWalk,'请从保留原始步态的工作台工程开始')
const session=createSession(source),initial=hash(source)
await mkdir(out,{recursive:true})
const dir=await mkdtemp(join(out,'check-'))
console.log(dir)
const save=async (name,v)=>{
  const file=join(dir,name+'.json')
  await writeFile(file,JSON.stringify(v))
  return file
}
const results={inputDigest:initial,steps:{reference,opposite,alternate,step,band},versions:{}}
async function check(name,project,offset,options={}){
  const file=await save(name+'.take',project)
  const opened=await load(file)
  assert.equal(hash(opened),hash(project))
  const {rows,report}=replay(opened,name,options)
  report.zFromSource=offset
  results.versions[name]=report
  await save(name+'.trace',rows.map(({field,vertices,...row})=>row))
  const {counts,followMM,heelIntrusionMM,toeIntrusionMM,displacementMM,stanceDriftMM}=report
  console.log(name,counts,[followMM,heelIntrusionMM,toeIntrusionMM,displacementMM,stanceDriftMM].map(x=>x.toFixed(3)))
  return rows
}
const first=await check('source',session.project,0)
const shift=(take,z,x=0)=>edited(take,{action:'actor',id:actor,value:[x,0,z]})
const undo=()=>{
  const p=session.undo()
  assert.equal(hash(p.project),initial)
  session.approve(p.id)
  assert.equal(hash(session.project),initial)
}
let ref,referenceRows
for(const [name,z] of [['opposite',opposite],['alternate',alternate],['reference',reference]]){
  const proposal=session.propose(shift(session.project,z))
  assert.equal(hash(session.project),initial)
  assert.equal(hash(proposal.project.systems),hash(source.systems))
  const rows=await check(name,proposal.project,z)
  results.versions[name].fromSource=compare(first,rows)
  session.approve(proposal.id)
  if(name==='reference'){ref=session.project;referenceRows=rows}
  else undo()
  await save('report',results)
}
const candidates=[]
const proposals=[['minus',-step,0],['plus',step,0]]
for(const sx of [-1,1])for(const sz of [-1,1]){
  const suffix=(sx<0?'-x':'+x')+(sz<0?'-z':'+z')
  proposals.push(['diagonal'+suffix,sz*step/2,sx*step])
  if(band!==step/2)proposals.push(['wide'+suffix,sz*band,sx*step])
}
for(const [name,dz,dx] of proposals){
  const proposal=session.propose(shift(session.project,dz,dx))
  assert.equal(hash(session.project),hash(ref))
  assert.equal(hash(proposal.project.systems),hash(source.systems))
  const rows=await check(name,proposal.project,reference+dz)
  results.versions[name].xFromSource=dx
  results.versions[name].fromReference=compare(referenceRows,rows)
  candidates.push(results.versions[name])
  session.discard(proposal.id)
  await save('report',results)
}
const baseline=results.versions.reference
const tick=baseline.worst.tick,side=baseline.worst.side
for(const [name,r] of Object.entries(results.versions)){
  const trace=await load(join(dir,name+'.trace.json'))
  r.atReferenceWorst={tick,side,...trace[tick].feet[side]}
}
results.decision=suggestRoute(baseline,candidates)
const name=results.decision.suggestion
if(name){
  const move=session.propose(await load(join(dir,name+'.take.json')))
  session.approve(move.id)
  const revert=session.undo()
  session.approve(revert.id)
  assert.equal(hash(session.project),hash(ref))
  const redo=session.redo()
  assert.equal(hash(redo.project),hash(move.project))
  session.discard(redo.id)
}
undo()
const restored=await check('restored',session.project,0,{reverse:false})
results.restored=compare(first,restored)
assert.equal(results.restored.changed,0)
assert.equal(hash(await load(input)),initial)
results.verified=true
await save('report',results)
console.log('verified',results.decision)
