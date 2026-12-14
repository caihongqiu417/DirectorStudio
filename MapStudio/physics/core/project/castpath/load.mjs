import {join} from 'node:path'
import assert from 'node:assert/strict'
import {file,inspect} from '../castinput/load.mjs'
import {contact,captures} from '../casttrial/load.mjs'
import {readPack} from '../pack.mjs'
import {rehearse,readExchange} from '../exchange/index.mjs'
import {stableRehearsal} from '../fadewrist/transport.mjs'
import {sets} from './sets.mjs'

const json=async(...args)=>JSON.parse(await file(...args))
function summary(report,timing){
  const value=contact(report,inspect(report,timing))
  const slots=['giver','receiver'].map(k=>report.summary.roles[k])
  function peak(field,from=0,to=report.rows.length-1,hands=slots){
    return report.rows.slice(from,to+1).flatMap(r=>hands.map(j=>({tick:r.tick,value:r.hands[j][field]})))
      .reduce((a,b)=>b.value>a.value?b:a)
  }
  const hold=timing.cut
  value.wrist={step:peak('wristStepMm'),angle:peak('relativeDeg')}
  value.elbow=peak('elbowStepMm')
  value.retreat=peak('elbowStepMm',hold+1,timing.end-1,[slots[0]])
  return value
}

export async function* paths(home,set=sets[1]){
  const root=join(home,'castpath'),prior=join(home,'casttrial')
  const host=join(root,set.host),build=join(root,set.build),series=join(root,set.series),film=join(series,set.film)
  const rows=await json(join(build,'selection.json'),set.manifest)
  const receipt=await json(join(host,'receipt.json'),set.stamp)
  const saved=await json(join(host,'reopen.json'),set.reopen)
  const audit=await json(join(series,'series.json'),set.audit)
  const previous=join(prior,captures.host),reference=join(prior,captures.series)
  const parents=await json(join(previous,'receipt.json'),captures.stamp)
  const before=await json(join(reference,'series.json'),captures.audit)
  const movies=await json(join(film,'film.json'),set.view)
  const watch=await json(join(film,set.watch,'report.json'),set.replay)
  assert(watch.completed&&!watch.network.length&&!watch.errors.length&&watch.film===set.view)
  assert.equal(watch.movies.length,rows.length*2)
  for(const [i,row] of rows.entries()){
    const stamp=receipt[i],proof=audit.records[i],movie=movies[i]
    assert.equal(row.copy,proof.copy)
    assert.equal(stamp.copy,row.copy)
    const candidate=await file(join(host,i+'.directorpack'),stamp.copy)
    await file(join(build,i+'.directorpack'),stamp.copy)
    const edited=await readPack(candidate)
    const reopened=await readPack(await file(join(host,i+'-saved.directorpack'),saved[i]))
    assert.deepEqual(reopened.doc,edited.doc)
    for(const [key,digest] of Object.entries(stamp.files))await file(join(host,i+'.'+key),digest)
    const report=await json(join(series,audit.report,i+'.json'),proof.report)
    assert.deepEqual(report.receipt,stamp)
    assert.equal(report.pairDigest,proof.pairs)
    await file(join(series,audit.pairs,i+'.pairs.json.gz'),proof.pairs)
    assert.deepEqual(movie.candidate,stamp)
    const delta=await json(join(film,i+'.compare.json'),movie.comparison)
    assert.equal(delta.peakMm,0)
    assert.equal(delta.details.ownerChanged.length,0)
    assert.equal(delta.details.propChanged.length,0)
    const clips={}
    for(const side of ['front','reverse']){
      const key=i+'-'+side
      const data=await file(join(film,key+'.mp4'),movie.views[key])
      const replay=watch.movies.find(v=>v.file===key+'.mp4')
      assert(replay.ended&&replay.rate===1&&!replay.dropped&&replay.observed===stamp.duration)
      clips[side]=data.toString('base64')
    }
    if(row.base==='castinput'){
      assert.equal(stamp.copy,parents[i].copy)
      assert.deepEqual(stamp.files,parents[i].files)
      continue
    }
    assert.equal(row.base,'casttrial')
    assert.equal(row.source,parents[i].copy)
    assert.deepEqual(movie.original,parents[i])
    const changes=delta.details
    assert.deepEqual([changes.unexpectedHands,changes.outside],[[],[]])
    assert(changes.peak.targetErrorMm.value<.01&&changes.peak.wristTurnDeg.value<.001)
    const original=await file(join(previous,i+'.directorpack'),row.source)
    const old=await json(join(reference,before.report,i+'.json'),before.records[i].report)
    const target=await file(join(build,i+'.target.json'),row.fit)
    const input=k=>file(join(previous,i+'.'+k+'.json'),parents[i].files[k+'.json'])
    const data={target,world:await input('world'),states:await input('states')}
    const run=set.stable?stableRehearsal:rehearse
    const route=await run(original,parents[i],data)
    assert.equal(route.signature,stamp.copy)
    const track=await readExchange(edited.doc)
    assert.equal(JSON.stringify(track),JSON.stringify(route.track))
    for(const k of track.keys)assert(k.tick<row.timing.cut?!k.give.active:!k.take.active)
    yield {index:i,title:edited.doc.title,original:original.toString('base64'),candidate:candidate.toString('base64'),
      seal:{original:row.source,candidate:stamp.copy},timing:row.timing,clips,before:summary(old,row.timing),
      after:summary(report,row.timing),propMm:delta.peakMm,mode:'path'}
  }
}
