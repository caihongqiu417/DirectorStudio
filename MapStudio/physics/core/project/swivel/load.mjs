import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {sha,bytesOf} from '../pack.mjs'
import {load} from '../exchange/load.mjs'
import {rehearse} from './index.mjs'
import {openReview} from './review.mjs'

// Trusted local fixture receipts, independent from the files being opened.
export const parentSet={
  host:'host-h1j4nwdn',series:'series-k_rxxh_p',film:'film-bjbt0ch0',
  records:'467e6dc82a80fafe6058a6d77c8cfcb95035323e1ff3ab7d709960c871cd31e4',
  movies:'bc8692b54b71f920af32112e70c71af409794fe3bc50f476ca76bc30ec6fb4bb'
}
export const primary={
  host:'host-fxe6jutl',series:'series-o48a1o2a',
  stamp:'dff58af3176790c40a4e2b17ab67b95ab855b81ea5d4f93d3435315ac3b7d2eb',
  motion:'armplane/native-rau8sdp3',cover:'armcover/verify-82aa944b42/review-wlv3r1_9',
  summaries:[
    ['809afb4e4436b51249cb87efca26ec632cf126b63f75d41aee5edc8bdaf20668',
     '0a531688e962e54dc8bfadbc86e3a15f87b179254b61478a1c299344924f9ab7',
     '02e361fa39ff0a66124fe87a4b619f58686014e45b52a2b13c7cc7bf280aacd5',
     '6c288c5f7536dcd1e334760d03e5246b0aca310054d793b82655accc649b553d'],
    ['9c5fbe07fe39643ae6ca5c1add7937503e06eb383389f07a20afc31ce1e51127',
     'c58400c72932766e403bf10c977751d408938038db402fb3577134b9b5f7ce4e',
     '4f58af815b1c70053db8e93998c44b96233fde3028a4a26d807dce014b1dc5f4',
     '875461d500f8254ca56e87192b7ddd67a67e9b15c7c69c0917f2667d91b73405']
  ]
}

export async function file(path,digest){
  const bytes=await readFile(path)
  if(digest!==undefined)assert.equal(await sha(bytes),digest,path)
  return bytes
}
const json=async(...args)=>JSON.parse(await file(...args))
export async function review(home,set=primary){
  const controls=await load(home,parentSet)
  const dir=join(home,'swivel',set.host),previous=join(home,'exchange',parentSet.host)
  const samples=join(home,'swivel',set.series)
  const selection=await json(join(dir,'selection.json'))
  assert(/^build-[a-zA-Z0-9_-]+$/.test(selection.build))
  const build=await json(join(home,'swivel',selection.build,'report.json'),selection.manifest)
  assert.equal(build.parent,parentSet.host)
  for(const k of [build.poles,build.twist].filter(Boolean))assert(/^[a-zA-Z0-9_-]+$/.test(k))
  const signed=await json(join(samples,'approval.json'),set.stamp)
  const series=await json(join(samples,'series.json'),signed.series)
  const jobs=[]
  for(const [i,job] of controls.entries()){
    const {original,candidate:parent}=job.input
    const row=series.records[i],record=build.records[i]
    assert.equal(record.source,job.seal.original)
    assert.equal(record.parent,job.seal.candidate)
    const candidate=await file(join(dir,i+'.directorpack'),row.copy)
    const receipt=job.input.evidence.report.receipt
    const files={
      world:await file(join(previous,i+'.world.json'),receipt.files['world.json']),
      states:await file(join(previous,i+'.states.json'),receipt.files['states.json']),
      poles:await file(join(home,'armplane',build.poles,i+'.pole.json'),record.plan)
    }
    if(build.twist)files.twist=await file(join(home,'twistplane',build.twist,i+'.twist.json'),record.calibration.axis)
    const trial=await rehearse(parent,receipt,files)
    assert.equal(record.signature,row.copy)
    assert.equal(trial.signature,row.copy)
    assert.equal(trial.token,record.token)
    assert.deepEqual(trial.changed,record.pivot)
    const proof=set.summaries[i],c=signed.checks[i]
    const evidence={
      report:await json(join(samples,series.report,i+'.json'),row.report),
      compare:await json(join(samples,i+'.compare.json'),row.compare),
      drift:await json(join(samples,i+'.delta.json'),row.delta),
      history:await json(join(dir,i+'.history.json')),
      reference:await json(join(samples,i+'.parent.compare.json'),c.compare),
      change:await json(join(samples,i+'.parent.delta.json'),c.delta),
      native:await json(join(home,set.motion,i+'.native.json'),proof[0]),
      cover:{
        previous:await json(join(home,set.cover,i+'-previous.json'),proof[1]),
        trial:await json(join(home,set.cover,i+'-trial.json'),proof[2])
      },
      alerts:await json(join(home,set.cover,i+'-change.json'),proof[3])
    }
    assert.deepEqual(evidence.reference.original,receipt)
    assert.deepEqual(evidence.compare.original,job.receipt)
    assert.equal(evidence.report.pairDigest,row.pairs)
    await file(join(samples,series.pairs,i+'.pairs.json.gz'),row.pairs)
    for(const [k,prefix] of [['previous','parent/'],['trial','']]){
      await file(join(dir,prefix+i+'.arms.gz'),evidence.cover[k].caps.sha)
    }
    const clips={}
    for(const [kind,ref] of Object.entries(signed.reels)){
      const source=join(samples,ref.folder)
      const rec=(await json(join(source,'film.json'),ref.hash))[i]
      assert.equal(rec.label,String(i))
      assert.deepEqual(rec.original,kind==='source'?job.receipt:receipt)
      assert.deepEqual(rec.candidate,evidence.report.receipt)
      clips[kind]={}
      for(const side of ['front','reverse']){
        const name=i+'-'+side
        assert(rec.views[name])
        clips[kind][side]=await file(join(source,name+'.mp4'),rec.views[name])
      }
    }
    assert(clips.source&&clips.parent)
    const seal={original:record.source,parent:record.parent,candidate:record.signature,evidence:await sha(bytesOf(evidence))}
    const input={original,parent,candidate,evidence}
    const state=await openReview(input,seal)
    jobs.push({seal,input,state,clips,files,receipt})
  }
  return jobs
}
