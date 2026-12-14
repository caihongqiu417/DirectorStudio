import {join} from 'node:path'
import assert from 'node:assert/strict'
import {file} from '../swivel/load.mjs'
import {checkSeam} from '../axisverify/load.mjs'
import {shoulders} from '../clavicle/load.mjs'
import {prepare as retreat} from '../exchangedesk/data.mjs'

const proofs=['98f7ec465b8244709a5e917af602c47c6770d297e356274a0396c025d201e091',
  '6e643ec68e05e8f8db8fbd189d17c4eda5faf6c727eabcf21367cf8634769dd0']
export async function prepare(home){
  const controls=await retreat(home,'third')
  const dir=join(home,'collarview/film-b3ihjubv')
  const jobs=[]
  for(const [i,job] of (await shoulders(home)).entries()){
    const record=JSON.parse(await file(join(dir,i+'.record.json'),proofs[i]))
    const rows=JSON.parse(await file(join(dir,i+'.views.json'),record.viewsHash))
    const check=JSON.parse(await file(join(dir,i+'.match.json'),record.matchHash))
    assert.equal(check.length*2,rows.length)
    checkSeam(job,record,rows)
    const {input,seal,prior}=job
    const reference=controls[i].baseline
    assert.deepEqual(reference.receipt,input.evidence.compare.original)
    const clips={}
    for(const [kind,views] of Object.entries(job.clips)){
      clips[kind]=Object.fromEntries(Object.entries(views).map(([side,data])=>[side,data.toString('base64')]))
    }
    clips.seam={}
    for(const side of ['front','reverse']){
      const key=i+'-'+side+'.mp4',meta=record.files[key]
      assert.equal(+meta.nb_read_frames,record.last-record.first+1)
      assert.equal(meta.avg_frame_rate,record.fps+'/1')
      clips.seam[side]=(await file(join(dir,key),meta.sha)).toString('base64')
    }
    const packs=Object.fromEntries(['original','parent','candidate'].map(k=>[k,input[k].toString('base64')]))
    const elbow=input.evidence.native.data.third.elbowRelativeStep
    const focus=elbow.indexOf(Math.max(...elbow))
    jobs.push({i,title:record.title,mode:'shoulder',source:reference.rows,parent:prior.input.evidence.report.rows,
      focus,clips,rows,packs,seal,evidence:input.evidence})
  }
  return jobs
}
