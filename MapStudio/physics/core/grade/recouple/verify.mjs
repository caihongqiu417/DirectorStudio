import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {inspect,signature} from './index.mjs'
import {onGrade} from './ground.mjs'
import {respond} from './react.mjs'
const [run,audit,extra,surface]=process.argv.slice(2)
if(!run||!audit)throw Error('请提供试算目录和独立整面复核目录')
const load=async (base,name)=>JSON.parse(await readFile(join(base,name+'.json'),'utf8'))
const index=await load(audit,'index').catch(error=>{
  if(error.code==='ENOENT')return {}
  throw error
})
const before=await load(run,'original.take'),report=await load(run,'report')
const plan=report.plan
assert.equal(await signature(before),report.source)
for(const [name,record] of Object.entries(report.results)){
  const project=await load(run,name+'.take'),raw=await load(run,name)
  assert.equal(await signature(project),record.source)
  assert.equal(await signature(raw),record.proof)
  assert.equal(record.replay,true)
  assert.deepEqual(project.systems,before.systems)
  assert.ok(record.boneMM<1e-5)
  if(name!=='original'){
    const {options,feedback}=project.metadata.recouple
    if(name==='response'){
      const radius=before.systems.rigid.proxies.find(p=>p.actor===plan.id&&p.joint===plan.side+'Shin').radius
      const react=respond(await load(run,'forward'),plan,{radius,kneeGain:.3,footGain:.4})
      assert.equal(await signature(react),await signature(feedback))
    }
    const result=onGrade(before,plan,options,feedback)
    assert.equal(await signature(result.take),record.source)
  }
  const proof=await load(audit,name)
  const review=await inspect({project,raw},proof,index[name])
  assert.ok(Number.isInteger(review.directSeparatedSteps))
  if(name==='forward')assert.equal(review.directSeparatedSteps,0)
  const {impulses,sampled,soles}=proof
  console.log(name,'箱体最近毫米',sampled.closest.gapMM,'冲量子步',impulses.proxySteps,'分离子步',
    impulses.separatedSteps,'对应部位分离子步',review.directSeparatedSteps,'双鞋最低毫米',
    Math.min(soles.Left.minGap.mm,soles.Right.minGap.mm),review.issues)
  if(name==='forward'||name==='response'){
    assert.equal(impulses.separatedSteps,0)
    assert.ok(impulses.proxySteps>0)
    assert.ok(Object.keys(proof.crossings).every(k=>k==='LeftThigh-RightThigh'))
    for(const f of Object.values(soles)){
      assert.ok(f.minGap.mm>=0&&f.maxSupportGap.mm<=1&&f.maxDrift.mm<=1)
    }
  }
}
if(extra&&surface){
  const project=await load(extra,'swing.take'),raw=await load(extra,'swing')
  const detail=await load(extra,'report')
  assert.equal(await signature(project),detail.source)
  assert.equal(await signature(raw),detail.proof)
  const {options,feedback}=project.metadata.recouple
  const result=onGrade(before,plan,options,feedback)
  assert.equal(await signature(result.take),detail.source)
  const summary=await load(surface,'summary')
  const review=await inspect({project,raw},summary)
  assert.equal(review.directSeparatedSteps,0)
  assert.equal(summary.impulses.separatedSteps,0)
  assert.ok(summary.impulses.proxySteps>0)
  assert.ok(Object.keys(summary.crossings).every(k=>k==='LeftThigh-RightThigh'))
  assert.ok(Object.values(summary.soles).every(f=>f.minGap.mm>=0&&f.maxSupportGap.mm<=1&&f.maxDrift.mm<=1))
  console.log('摆速复验',review)
}
