import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {sha,bytesOf,readPack} from '../pack.mjs'
import {handover} from './index.mjs'

export const fixtures={
  build:'build-veLgWl',host:'host-vmi2oavz',series:'series-b8n580o5',
  manifest:'865aaf8ff5d4a016aea1dbbc5dab0308ea7afe9e9399d881a2ecee59f1bd7db5',
  stamp:'b1a4463fe704a31b0d0dcae2b8e4253105989f835608fc4396877b4b70630f52',
  audit:'ae04f651db49867c003e7a1ac90c349de3754589fd5f727be7ee597d47a7cb0f'
}
export async function file(path,digest){
  assert.match(digest,/^[a-f0-9]{64}$/)
  const data=await readFile(path)
  assert.equal(await sha(data),digest,path)
  return data
}
const json=async(...args)=>JSON.parse(await file(...args))
export function inspect(report,time){
  assert.equal(report.rows.length,time.frames)
  const {first,cut,end,giver,receiver}=time
  for(const [tick,row] of report.rows.entries()){
    assert.equal(row.tick,tick)
    assert.equal(row.owner,tick<first||tick>=end?'':tick<cut?giver:receiver,'持有人不符 '+tick)
    assert.equal(row.hands.length,4)
  }
  const {frameStats,sweepStats}=report.summary
  return {frames:Object.keys(frameStats.cross).map(Number),intervals:Object.keys(sweepStats.cross).map(Number),
    unresolved:sweepStats.unresolved}
}

// Iterate one work at a time. The trust anchors are held by the caller, never read from an input package.
export async function* inputs(home,set=fixtures){
  const root=join(home,'castinput')
  const build=join(root,set.build),host=join(root,set.host),series=join(root,set.series)
  const sources=await json(join(build,'selection.json'),set.manifest)
  const receipts=await json(join(host,'receipt.json'),set.stamp)
  const audit=await json(join(series,'series.json'),set.audit)
  assert.equal(sources.length,receipts.length)
  assert.equal(Object.keys(audit.records).length,sources.length)
  for(const [i,entry] of sources.entries()){
    const {token,...info}=entry
    assert.equal(await sha(bytesOf(info)),token)
    const receipt=receipts[i],record=audit.records[i]
    assert.equal(record.copy,receipt.copy)
    await file(join(build,i+'.directorpack'),info.copy)
    const source=await readPack(await file(join(host,i+'-input.directorpack'),info.copy))
    assert.equal(source.hashes.get('project.director'),info.source)
    assert.deepEqual(handover(source.doc),info.timing)
    const pack=await readPack(await file(join(host,i+'.directorpack'),receipt.copy))
    await file(join(host,i+'-saved.directorpack'),receipt.copy)
    assert.deepEqual(handover(pack.doc),info.timing)
    const files={}
    for(const [key,digest] of Object.entries(receipt.files)){
      const data=await file(join(host,i+'.'+key),digest)
      if(key.endsWith('.json'))files[key.slice(0,-5)]=data
    }
    const report=await json(join(series,audit.report,i+'.json'),record.report)
    await file(join(series,audit.pairs,i+'.pairs.json.gz'),record.pairs)
    assert.deepEqual(report.receipt,receipt)
    assert.equal(report.pairDigest,record.pairs)
    yield {i,info,pack,receipt,files,report,counts:inspect(report,info.timing)}
  }
}
