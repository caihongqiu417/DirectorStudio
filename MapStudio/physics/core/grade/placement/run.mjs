import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {createSession} from '../../../index.mjs'
import {audit} from '../drive/audit.mjs'
import {hash} from '../recheck/replay.mjs'
import {dist} from '../../../actors/math.mjs'
import {capture,poseStats} from './measure.mjs'
import {planPlacement,motionCandidate} from './index.mjs'

const [root,input]=process.argv.slice(2)
if(!root||!input)throw Error('需要独立输出目录和上一轮反馈工程目录')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'run-'))
console.log(out)
const load=async file=>JSON.parse(await readFile(file,'utf8'))
const save=async (file,value)=>{
  const path=join(out,file+'.json')
  await writeFile(path,JSON.stringify(value))
  return path
}
const ref=await load(join(input,'report.json'))
assert.ok(ref.verified)
const report={routes:[]}
for(const {index,id,after:base} of ref.routes){
  const original=join(input,index+'-feedback.take.json')
  const source=await load(original)
  const trace=await load(join(input,index+'-feedback.trace.json'))
  const session=createSession(source)
  const props=new Set(source.systems.environment.probes.map(p=>p.body).filter(Boolean))
  assert.equal(props.size,1)
  const [boxId]=props
  const radii=Object.fromEntries(['Left','Right'].map(s=>[s,source.systems.rigid.proxies.find(p=>p.actor===id&&p.joint===s+'Shin').radius]))
  const opts={id,boxId,radii,fps:source.fps}
  const samples=capture(source,opts,base)
  const layer=planPlacement(samples,opts)
  const visual=await load(await save(index+'-display',layer))
  const {probes,summary}=capture(source,opts,base,visual)
  await save(index+'-display.trace',probes)
  const info={index,source:hash(source),base,display:summary,variants:[]}
  report.routes.push(info)
  let best=base,winner=source
  const changed=Object.values(layer.legs).some(leg=>leg.some(p=>p.change>1e-6))
  console.log(index,'native',base.targetShin.value,'display',summary.after.after,'contact-gap',summary.largestSeparationMM)
  for(const strength of changed?[1,.5]:[1]){
    const offer=session.propose(motionCandidate(source,layer,strength))
    const proposal=offer.project
    const geometry=poseStats(source,proposal,id)
    assert.ok(geometry.lengthMM<.001)
    assert.equal(hash(source.systems),hash(proposal.systems))
    assert.equal(hash(session.project),info.source)
    const {result:r,rows}=audit(proposal)
    const boxMaxMM=Math.max(...rows.map((p,i)=>1000*dist(p.center,trace[i].center)))
    const waveMaxMM=Math.max(...rows.map((p,i)=>Math.abs(p.wave-trace[i].wave)))
    const reasons=[]
    if(r.targetShin.value<base.targetShin.value)reasons.push('小腿相交加重')
    if(r.targetSole.value<Math.min(0,base.targetSole.value)-3)reasons.push('脚掌相交增大超过 3 毫米')
    if(r.stance.heelDrift>base.stance.heelDrift+1)reasons.push('承重滑动增加超过 1 毫米')
    if(boxMaxMM>100)reasons.push('箱子偏离原路径超过 10 厘米')
    if((r.hitTicks.length>0)!==(base.hitTicks.length>0))reasons.push('推箱接触改变')
    if(r.cloth!==base.cloth||r.gate!==base.gate||r.wet!==base.wet)reasons.push('门、布或演员触水改变')
    assert.equal(r.stance.targetDrift,base.stance.targetDrift)
    assert.equal(r.stance.targetGap,base.stance.targetGap)
    if(!reasons.length&&r.targetShin.value>best.targetShin.value){
      best=r;winner=proposal;info.strength=strength
    }
    info.variants.push({strength,geometry,result:r,boxMaxMM,waveMaxMM,reasons})
    await save(index+'-'+strength+'.trace',rows)
    session.discard(offer.id)
    console.log(index,strength,'shin',r.targetShin.value,'sole',r.targetSole.value,'drift',r.stance.heelDrift,'box',boxMaxMM,reasons)
    await save('report',report)
  }
  const selected=session.propose(winner)
  const reopened=await load(await save(index+'-placement.take',selected.project))
  session.approve(selected.id)
  assert.equal(hash(session.project),hash(reopened))
  const replay=audit(reopened,{reverse:false})
  assert.equal(replay.result.digest,best.digest)
  session.approve(session.undo().id)
  assert.equal(hash(session.project),info.source)
  assert.equal(hash(await load(original)),info.source)
  assert.equal(hash(session.redo().project),hash(winner))
  info.selected=best
  info.strength??=0
  info.verified=true
  await save('report',report)
}
report.verified=true
await save('report',report)
