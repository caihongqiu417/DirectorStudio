import assert from 'node:assert/strict'
import {join} from 'node:path'
import {sha,bytesOf} from '../pack.mjs'
import {file,review} from '../swivel/load.mjs'
import {fitted,checkSurface} from '../axisverify/load.mjs'
import {openReview} from './review.mjs'

const sets=[
  ['e25523311bf177bd3722dd51a9ea4c1d42f25d596d81fd99f9c18a9d53b030fd',
   '06579ffd925c90fb63f6317945cf5998092be0ef8965ed3db0ac90f3aba77e05',
   '1537d82a7dab24c045a199f93da7ed886d2c9c3d3b2623ab454f0635d575f3e2'],
  ['d248fb1b93db4098b5ace3b4eac7baefa944b2640abf920d803d9b55471fc3c3',
   '1d4522bc9ebdfee17767e974eb5be2f4bdf3a061f3bab336ae938e38eca12745',
   'baab1e0f93a253ab5a92cdd907bc009dcf3410828f1055693d6aab322b31e1e5']
]
const json=async(...args)=>JSON.parse(await file(...args))
export async function shoulders(home){
  const prior=await review(home,fitted)
  const dir=join(home,'clavicle'),native=join(home,'collarcheck/native-6ediioc3')
  const notes=await json(join(native,'summary.json'),'fbe7dad07f4388c033d09b53cb273891503fc2b2147fafd6cdd3899f0bff2c74')
  const arms=join(dir,'verify-7ccfd35ca1/review-r2phzj72')
  const scans=await json(join(dir,'surface-2374d3d16f/checked-ynd96kqe/summary.json'),
    'ddea605460f0e5daeccb514b96f5de35ed9719c9d27f5a8b3dfe2ab24021c349')
  const host=join(dir,'host-3ger8pzi'),movies=join(dir,'series-46m520fl')
  const approved=await json(join(movies,'approval.json'),'4d9ed131bfaf1efe8ab396ec2985bbebe5e784418213acde2e8a59c52c4ef6c2')
  const manifest=await json(join(movies,'series.json'),approved.series)
  const result=[]
  for(const [i,b] of prior.entries()){
    const {original,candidate:parent}=b.input
    const details=manifest.records[i],ref=approved.checks[i]
    const proof=await json(join(native,i+'.collar.json'),notes[i].sha)
    assert.deepEqual(proof.ex2,b.input.evidence.report.receipt)
    assert.equal(proof.ex3.copy,details.copy)
    const candidate=await file(join(host,i+'.directorpack'),details.copy)
    await file(join(dir,'plan-eccnJC',i+'-small.json'),proof.plan)
    for(const [ext,hash] of Object.entries(proof.ex3.files))await file(join(host,i+'.'+ext),hash)
    const evidence={
      report:await json(join(movies,manifest.report,i+'.json'),details.report),
      compare:await json(join(movies,i+'.compare.json'),details.compare),
      drift:await json(join(movies,i+'.delta.json'),details.delta),
      history:await json(join(host,i+'.history.json')),
      reference:await json(join(movies,i+'.parent.compare.json'),ref.compare),
      change:await json(join(movies,i+'.parent.delta.json'),ref.delta),
      native:{proof,data:{original:b.input.evidence.native.data.original,third:proof.data.ex2,native:proof.data.ex3}},
      cover:{previous:await json(join(arms,i+'-previous.json'),sets[i][0]),
        trial:await json(join(arms,i+'-trial.json'),sets[i][1])},
      alerts:await json(join(arms,i+'-change.json'),sets[i][2])
    }
    assert.deepEqual(evidence.compare.original,b.input.evidence.compare.original)
    assert.equal(evidence.report.pairDigest,details.pairs)
    await file(join(movies,manifest.pairs,i+'.pairs.json.gz'),details.pairs)
    for(const [k,part] of [['previous','parent/'],['trial','']]){
      await file(join(host,part+i+'.arms.gz'),evidence.cover[k].caps.sha)
    }
    const input={original,parent,candidate,evidence}
    const seal={original:b.seal.original,parent:b.seal.candidate,candidate:details.copy,evidence:await sha(bytesOf(evidence))}
    const state=await openReview(input,seal)
    for(const [k,v] of [['original','parent'],['adjusted','candidate']])checkSurface({state,seal,input},scans[i+'-'+k+'.json.gz'],v)
    const clips={}
    for(const [kind,record] of Object.entries(approved.reels)){
      const folder=join(movies,record.folder)
      const film=(await json(join(folder,'film.json'),record.hash))[i]
      assert.equal(film.label,String(i))
      assert.deepEqual(film.original,kind==='source'?evidence.compare.original:proof.ex2)
      assert.deepEqual(film.candidate,proof.ex3)
      clips[kind]={}
      for(const side of ['front','reverse']){
        const key=i+'-'+side
        assert(film.views[key])
        clips[kind][side]=await file(join(folder,key+'.mp4'),film.views[key])
      }
    }
    assert(clips.source&&clips.parent)
    result.push({state,seal,input,clips,prior:b})
  }
  return result
}
