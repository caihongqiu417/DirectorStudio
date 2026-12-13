// Pair each output archive with its own independently re-opened Player
// geometry. Check the measured triangle counts before assembling UI records.
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import assert from 'node:assert/strict'
import {sha} from '../pack.mjs'
const [lib,prior,current,playback]=process.argv.slice(2)
const load=async(base,name)=>JSON.parse(await readFile(join(base,name+'.json'),'utf8'))
const save=(file,data)=>writeFile(join(out,file+'.json'),JSON.stringify(data),{flag:'wx'})
const out=await mkdtemp(join(lib,'../review-'))
console.log(out)
async function records(path){
  const witness=await load(path,'checked')
  assert(/^audit-[\w-]+$/.test(witness.source))
  const audit=await load(join(dirname(path),witness.source),'summary')
  return Object.entries(audit.clips).map(([key,item])=>{
    const {fps,frames,all,sha256}=item
    const result=witness.clips[key]
    assert.equal(frames,result.frames)
    assert.equal(all.pairs,result.pairs)
    assert(result.largestDiscrepancyMm<1e-4&&result.largestWitnessErrorMm<1e-4)
    assert.equal(all.pairs,all.intersections.reduce((s,[,v])=>s+v,0))
    return {fps,frames,pairs:all.intersections,copy:sha256,minimum:all.minimum.gapMm,tick:all.minimum.tick}
  })
}
const legacy=await records(prior)
const fresh=await records(current)
const report=await load(lib,'report')
const replay=await load(playback,'verify')
const hashes=await load(playback,'report')
for(const i of new Set(report.map(r=>r.i))){
  const key=i+'.original.take'
  const source=await load(lib,key)
  const records=source.native.fitChecks=[]
  for(const [j,r] of report.entries()){
    if(r.i!==i)continue
    const stem=i+'-'+r.label
    const name=stem+'.take'
    const take=await load(lib,name)
    assert.equal(await sha(await readFile(join(lib,stem+'.directorpack'))),r.copy)
    assert.equal(hashes[j].sha,r.copy)
    assert.equal(replay[j].name,stem)
    assert(replay[j].actorAndFloorExact&&replay[j].maxPositionMM<.001&&replay[j].maxAngleDeg<.001)
    const old=legacy.find(v=>v.copy===r.original)
    const now=fresh.find(v=>v.copy===r.copy)
    for(const record of [old,now]){
      assert(record&&record.frames===source.frames.length&&record.fps===source.fps)
      records.push(record)
    }
    r.audit=now.pairs.length
    r.priorHits=old.pairs.length
    r.first=old.pairs[0]?.[0]
    console.log(stem,r.priorHits,r.audit,now.minimum)
    await save(name,take)
  }
  await save(key,source)
}
await save('report',report)
