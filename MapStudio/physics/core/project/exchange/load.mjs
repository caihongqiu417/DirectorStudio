import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {bytesOf,sha} from '../pack.mjs'
import {rehearse} from './index.mjs'
import {prepareReview} from './review.mjs'
import assert from 'node:assert/strict'

export const reviewSet={
  host:'host-ul1osfbh',series:'series-1v8bexp_',film:'film-thpdtl0n',
  records:'61b898a357c0d9c126208a97caa73c8ceddc9144bd88c246ce5a14ae3cf56a18',
  movies:'d3a0896ad2728611d3cc469ddb2b89d4d8d3e36078fc8623d9d888af5443adff'
}

export async function load(home,ids=reviewSet){
  const read=async (path,expected)=>{
    const b=await readFile(path)
    if(expected)assert.equal(await sha(b),expected,path)
    return b
  }
  const json=async (...args)=>JSON.parse(await read(...args))
  const host=join(home,'exchange',ids.host)
  const series=join(home,'exchangecheck',ids.series)
  const reel=join(series,ids.film)
  const selection=await json(join(host,'selection.json'))
  const build=await json(join(home,'exchange',selection.build,'report.json'),selection.manifest)
  const family=build.family??'exchangefit'
  assert(['exchangefit','farewell'].includes(family))
  const source=join(home,'exchangehost',build.source)
  const before=await json(join(source,'receipt.json')),after=await json(join(host,'receipt.json'))
  const manifest=await json(join(series,'series.json'),ids.records)
  const films=await json(join(reel,'film.json'),ids.movies)
  const jobs=[]
  assert(films.length>0&&films.length===before.length&&films.length===after.length)
  for(const [i,film] of films.entries()){
    const k=String(i)
    const m=manifest.records[k],record=build.records[i]
    assert.equal(film.label,k)
    assert.equal(film.sameInput,false)
    assert.deepEqual(film.original,before[i])
    assert.deepEqual(film.candidate,after[i])
    const original=await read(join(source,k+'.directorpack'),record.source)
    const candidate=await read(join(host,k+'.directorpack'),m.copy)
    const files={
      states:await read(join(source,k+'.states.json')),
      world:await read(join(source,k+'.world.json')),
      target:await read(join(home,family,build.fit,k+'.target.json'),record.plan)
    }
    const trial=await rehearse(original,before[i],files)
    assert.equal(trial.signature,m.copy)
    assert.equal(record.signature,m.copy)
    assert.equal(trial.token,record.token)
    const evidence={
      compare:await json(join(series,k+'.compare.json'),m.compare),
      drift:await json(join(series,k+'.delta.json'),m.delta),
      report:await json(join(series,manifest.report,k+'.json'),m.report),
      history:await json(join(host,k+'.history.json'))
    }
    assert.deepEqual(evidence.compare.original,before[i])
    assert.deepEqual(evidence.report.receipt,after[i])
    assert.equal(evidence.report.pairDigest,m.pairs)
    await read(join(series,manifest.pairs,k+'.pairs.json.gz'),m.pairs)
    const seal={original:record.source,candidate:m.copy,plan:record.plan,evidence:await sha(bytesOf(evidence))}
    const input={original,candidate,evidence}
    const review=await prepareReview(input,seal)
    const clips={}
    for(const side of ['front','reverse']){
      const file=k+'-'+side
      assert(film.views[file])
      clips[side]=await read(join(reel,file+'.mp4'),film.views[file])
    }
    jobs.push({review,seal,input,clips,files,receipt:before[i]})
  }
  return jobs
}
