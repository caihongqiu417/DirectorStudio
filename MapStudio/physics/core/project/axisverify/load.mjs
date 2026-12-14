import assert from 'node:assert/strict'
import {join} from 'node:path'
import {sha} from '../pack.mjs'
import {review,file,primary} from '../swivel/load.mjs'

export const fitted={
  host:'host-gm4mfemp',series:'series-yti3fyp8',
  stamp:'20cc95423750eb4cb9968b0e906e01fac37cc2a565b1347062c86dcecf28455c',
  motion:'twistplane/native-7lpqohyp',cover:'armcover/verify-f4a05b96b5/review-kgzyhqdk',
  summaries:[
    ['298e08381eae29c8c3679eae981e2e4919482d41a279f27675d3712b06614ce3',
     primary.summaries[0][1],
     '7756187d735ca523a17b60c3da9e3a2940e304b3fb93d5c944130fafee5388ca',
     '6f294b4131b35c744166dc83e9b74007d8b6f106215d30a84ff2fc4dec7db247'],
    ['f08d29177e7280c52e4051395addbfe07475d8ae00798ad9fbce0daf19874f0e',
     primary.summaries[1][1],
     'f3d8e806dcd05485e1017539d49e6f6519f0ef99f0b2d498531f1f7a94c38f9b',
     '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945']
  ]
}
const sleeves=[
  ['film-kk7k8q7r','b1a47ae24def719e9994574972c7d896a51e4b9d7f59e7d9eb8099abbbe8b69d',
                  '04861db8f8fd52b13bdb777d507cd4f34cff4b6ac735b7d060f023734b5bad11'],
  ['film-6y0od99g','98a75313151203e5a582c16263979264b63c4de1df42f978bef799261be7a954',
                  'feb2ed65868f7a99de2ced269ac470d33c4a426556076515f6cdd4fef1183fa0']
]
const surface=['swivel/surface-479f67eeee/checked-ud7yrd4y/summary.json',
  'a3ede73da2f3cea3d29ab916588569a27180899264adafeef97e71d3e5bbac6e']

export function checkSeam(job,record,rows){
  const {first,last,cut}=job.state.info
  const {cover}=job.input.evidence
  const n=last-first+1
  assert.deepEqual(record.sources,[cover.previous,cover.trial].map(({caps:arms,receipt})=>({arms,receipt})))
  assert.deepEqual([record.first,record.last,record.frame,record.fps],[first,last,cut,cover.trial.receipt.fps])
  assert(record.peak>=first&&record.peak<=last&&record.counts.length===n&&rows.length===4*n)
  for(const [i,row] of rows.entries()){
    const j=Math.floor(i/4),view=row.view
    assert.deepEqual([row.tick,row.side,row.trial,view.pairs],[first+j,i%4<2?1:-1,!!(i%2),record.counts[j][i%2]])
    assert(view.uncovered===0&&view.visible<=view.n&&view.visible>=0&&view.visibleMm>=0&&
      view.visibleMm<=view.totalMm+1e-6&&Number.isFinite(view.totalMm))
    if(i%4>=2)assert(Math.abs(view.totalMm-rows[i-2].view.totalMm)<1e-6)
  }
}

async function wrist(home,i,v,job){
  const folder=join(home,'sleeveview',sleeves[v][0])
  const record=JSON.parse(await file(join(folder,i+'.record.json'),sleeves[v][1+i]))
  const rows=JSON.parse(await file(join(folder,i+'.views.json'),record.viewsHash))
  assert.equal(record.key,String(i))
  if(v)assert.equal(record.focusFrom,sleeves[0][i+1])
  checkSeam(job,record,rows)
  const clips={}
  for(const side of ['front','reverse']){
    const name=i+'-'+side+'.mp4',proof=record.files[name]
    assert.equal(+proof.nb_read_frames,record.last-record.first+1)
    assert.equal(proof.avg_frame_rate,record.fps+'/1')
    clips[side]=await file(join(folder,name),proof.sha)
  }
  return {record,rows,clips}
}

export const peak=values=>Math.max(...values.map(Math.abs))
export async function bind(base,trial){
  assert.equal(base.seal.original,trial.seal.original)
  assert.equal(base.seal.parent,trial.seal.parent)
  assert.notEqual(base.seal.candidate,trial.seal.candidate)
  assert.deepEqual(trial.files.poles,base.files.poles)
  const {native}=trial.input.evidence
  const proof={axis:await sha(trial.files.twist),base:base.seal.candidate}
  assert.deepEqual(native.calibration,proof)
  const plan=JSON.parse(trial.files.twist)
  const {frames,pivot}=trial.state.info
  assert.equal(plan.copy,proof.base)
  assert.equal(plan.frames.length,frames)
  assert.deepEqual(base.state.info.pivot,pivot)
  const ticks=[]
  for(const [t,k] of plan.frames.entries()){
    assert.equal(k.tick,t)
    assert([k.upperRadians,k.forearmRadians].every(Number.isFinite))
    if(k.upperRadians||k.forearmRadians){assert(pivot.includes(t));ticks.push(t)}
  }
  assert(ticks.length)
  const left=base.input.evidence.native.data,right=native.data
  for(const tag of ['original','third'])assert.deepEqual(left[tag],right[tag])
  for(const tag of ['bend','wristWorldStep','elbowStepMm']){
    assert(right.native[tag].every((value,t)=>Math.abs(value-left.native[tag][t])<.001))
  }
  for(const tag of ['forearmWorldTwist','elbowRelativeStep','wristRelativeStep']){
    assert(peak(right.native[tag])<=peak(left.native[tag])+.001)
  }
  return ticks
}

export function checkSurface(job,record,variant){
  const {frames,cut}=job.state.info
  assert.equal(record.source,job.seal[variant])
  assert(record.start>=0&&record.end<frames&&record.start<=cut&&record.end>=cut&&record.frame===cut)
  assert.equal(record.fps,job.input.evidence.report.receipt.fps)
  assert.equal(record.frameChecks,(record.end-record.start+1)*record.materialPairs)
  assert.equal(record.intervalChecks,(record.end-record.start)*record.materialPairs)
  assert(record.materialPairs>0&&Object.keys(record.channels).length===10)
  for(const c of Object.values(record.channels))assert.deepEqual([c.strict,c.between,c.unknown,c.unsure],[0,0,0,0])
}

// Independent captures for the same retreat. No mixing of motion curves or materials.
export async function pairs(home){
  const base=await review(home),next=await review(home,fitted)
  const materials=JSON.parse(await file(join(home,surface[0]),surface[1]))
  const result=[]
  for(const [i,trial] of next.entries()){
    const prior=base[i],ticks=await bind(prior,trial)
    const before=await wrist(home,i,0,prior),after=await wrist(home,i,1,trial)
    for(const k of ['rim','glove','side','peak','axis','title'])assert.deepEqual(after.record[k],before.record[k])
    for(const [t,row] of after.rows.entries())if(!row.trial)assert.deepEqual(row,before.rows[t])
    for(const [k,v] of [['original','parent'],['adjusted','candidate']])checkSurface(trial,materials[i+'-'+k+'.json.gz'],v)
    result.push({prior,trial,ticks,before,after})
  }
  return result
}
