import {join} from 'node:path'
import assert from 'node:assert/strict'
import {file,inputs,inspect} from '../castinput/load.mjs'
import {readPack,sha} from '../pack.mjs'
import {propose} from './index.mjs'

export const captures={
  build:'build-g3muZp',host:'host-u5cq_o3x',fit:'fit-_ucf05r6',series:'series-_w0s6fh0',
  film:'film-xfn2_f00',watch:'watch-tlUxZg',
  manifest:'1a3d3c034e99b6bf4c61b76810a8906a8a620fa602e41e8502d601ad59b6bf6c',
  stamp:'762b5c27e84c39e466ff42a82430f27529aeaf3f58afa04b3a1ab98e27a64516',
  reopen:'631a580e269b6be21edb2c2c446127c3f5d8fc5bb21ee4c9dd3aadd91793520f',
  audit:'1ba6a83d93aac95c53fa0553805e9785fc2ba82b5ffacefe465c1dc868597a36',
  view:'143ecc192a3c44af9e8087a5240356447022acb452c2ee7d2db1d58239b51be4',
  replay:'c638b68fc84a30772ae9c9e1a7dc6e6ef0532c5cff4988a33c47b6ea54a4b79c'
}
const json=async(...args)=>JSON.parse(await file(...args))
export function contact(report,counts){
  const {roles}=report.summary
  const grab=report.rows[report.receipt.frame]
  const hands=['giver','receiver'].map(name=>{
    const {padMm,skinMm,bendDeg}=grab.hands[roles[name]]
    assert([padMm,skinMm,bendDeg].every(Number.isFinite))
    return {padMm,skinMm,bendDeg}
  })
  return {...counts,hands}
}
export async function* verified(home,set=captures,originals){
  const base=join(home,'casttrial'),host=join(base,set.host),build=join(base,set.build)
  const pair=join(base,set.series),film=join(base,set.film)
  const rows=await json(join(build,'selection.json'),set.manifest)
  const receipt=await json(join(host,'receipt.json'),set.stamp)
  const saved=await json(join(host,'reopen.json'),set.reopen)
  const audit=await json(join(pair,'series.json'),set.audit)
  const footage=await json(join(film,'film.json'),set.view)
  const watch=await json(join(film,set.watch,'report.json'),set.replay)
  assert.equal(watch.film,set.view)
  assert(watch.completed&&!watch.network.length&&!watch.errors.length)
  for(const array of [receipt,saved,footage])assert.equal(array.length,rows.length)
  assert.equal(watch.movies.length,rows.length*2)
  let total=0
  for await(const source of inputs(home,originals)){
    const {i,pack,counts,info}=source
    const record=rows[i],stamp=receipt[i],evidence=audit.records[i],movie=footage[i]
    total++
    assert.deepEqual(source.info.timing,record.timing)
    assert.equal(pack.signature,record.source)
    const target=record.fit?await file(join(base,set.fit,i+'.target.json'),record.fit):null
    const result=await propose(source,target)
    assert.deepEqual([result.mode,result.ticks,result.token,result.signature],
      [record.mode,record.ticks,record.token,record.copy])
    assert.equal(record.copy,stamp.copy)
    assert.equal(record.copy,evidence.copy)
    const candidate=await file(join(host,i+'.directorpack'),stamp.copy)
    await file(join(build,i+'.directorpack'),stamp.copy)
    const opened=await readPack(await file(join(host,i+'-saved.directorpack'),saved[i]))
    assert.deepEqual(opened.doc,(await readPack(candidate)).doc)
    for(const [name,digest] of Object.entries(stamp.files))await file(join(host,i+'.'+name),digest)
    const report=await json(join(pair,audit.report,i+'.json'),evidence.report)
    await file(join(pair,audit.pairs,i+'.pairs.json.gz'),evidence.pairs)
    assert.deepEqual(report.receipt,stamp)
    assert.equal(report.pairDigest,evidence.pairs)
    const after=contact(report,inspect(report,record.timing)),before=contact(source.report,counts)
    assert.deepEqual(movie.original,source.receipt)
    assert.deepEqual(movie.candidate,stamp)
    const delta=await json(join(film,i+'.compare.json'),movie.comparison)
    assert.equal(delta.mode,record.mode)
    assert.equal(delta.offsetMm.length,record.timing.frames)
    assert.equal(Math.max(...delta.offsetMm),delta.peakMm)
    for(const side of ['front','reverse']){
      const key=i+'-'+side,name=key+'.mp4'
      const bytes=await file(join(film,name),movie.views[key])
      const play=watch.movies.find(m=>m.file===name)
      assert(play.ended&&play.rate===1&&play.fps===record.timing.fps&&play.count===record.timing.frames)
      assert.equal(play.observed,play.count)
      assert.equal(play.dropped,0)
      assert.equal(await sha(bytes),movie.views[key])
    }
    yield {index:i,title:pack.doc.title,source:pack.bytes,candidate,mode:record.mode,
      seal:{original:record.source,candidate:record.copy},before,after,info,
      propMm:delta.peakMm,peakTick:delta.peakTick,film:set.film,views:movie.views}
  }
  assert.equal(total,rows.length)
}
