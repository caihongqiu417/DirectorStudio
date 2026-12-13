// Produce portable edit documents, including the restored state, and replay
// every joint against the CLI evaluation to detect stale solver outputs.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {shot,compile,project} from './model.mjs'
import {dist} from '../math.mjs'
import {verify} from '../export/verify.mjs'

const root=join(process.env.ACTOR_HOME,'production'), reports=process.env.ACTOR_REPORTS
const out=join(reports,'projects')
mkdirSync(out,{recursive:true})
const json=path=>JSON.parse(readFileSync(path,'utf8'))
const source=shot(json(join(root,'Seated.actor.json')))
const results=[]
for(const key of ['original','low','raised','high','moved','undo']){
  const {edit:{height,walk:[x,,z],yaw}}=json(join(reports,key+'.take.json'))
  const next=project(source,{height,x,z,yaw,enabled:true})
  const file=join(out,key+'.actor.json')
  writeFileSync(file,JSON.stringify(next))
  const loaded=shot(json(file))
  const {solved}=compile(loaded,loaded.edit)
  const {actors}=json(join(reports,key+'.json'))
  assert.equal(solved.length,actors.length)
  let maxErrorM=0
  for(const [tick,j] of solved.entries()){
    for(const k of Object.keys(j))maxErrorM=Math.max(maxErrorM,dist(j[k],actors[tick].joints[k]))
  }
  assert.ok(maxErrorM<1e-9,key+' '+maxErrorM)
  results.push({key,frames:solved.length,maxErrorM,edit:loaded.edit})
}
assert.deepEqual(json(join(out,'original.actor.json')),json(join(out,'undo.actor.json')))
assert.deepEqual(shot(json(join(root,'browser','High.actor.json'))),shot(json(join(out,'high.actor.json'))))
for(const [name,edit] of [['opposite',{height:.42,x:-.065,z:.04,yaw:-.15}],
                            ['outside',{height:.58,x:.20,z:-.20,yaw:.31}]]){
  writeFileSync(join(out,name+'.actor.json'),JSON.stringify(project(source,{...edit,enabled:true})))
}
writeFileSync(join(out,'checks.json'),JSON.stringify(results,null,2))
console.log(results.map(r=>[r.key,r.maxErrorM]))

// Browser and Node math can round the last printed decimal differently.
// Check both the actual download and the independently reconstructed joints.
const bvh=readFileSync(join(root,'browser','High.bvh'),'utf8')
const reference=readFileSync(join(reports,'bvh','high.bvh'),'utf8').split(/\s+/)
const tokens=bvh.split(/\s+/)
assert.equal(tokens.length,reference.length)
const deltas=tokens.flatMap((s,i)=>s===reference[i]?[]:[Math.abs(Number(s)-Number(reference[i]))])
assert.ok(deltas.every(d=>d<1e-9))
const {fps,actors}=json(join(reports,'high.json'))
const verified=verify(bvh,actors.map(a=>a.joints),{fps})
assert.ok(verified.three.allMm.max<.001&&verified.project.allMm.max<.001)
const stats={bvhSha256:createHash('sha256').update(bvh).digest('hex'),differentTokens:deltas.length,
  largestDelta:deltas.reduce((m,d)=>Math.max(m,d),0),...verified}
writeFileSync(join(reports,'bvh','browser.report.json'),JSON.stringify(stats,null,2))
console.log(stats.differentTokens,stats.largestDelta,verified.three.allMm)
