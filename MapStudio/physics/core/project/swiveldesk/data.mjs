import {pairs} from '../axisverify/load.mjs'
import {prepare as retreat} from '../exchangedesk/data.mjs'
import assert from 'node:assert/strict'

export async function prepare(home){
  const controls=await retreat(home,'third')
  const jobs=[]
  for(const [i,pair] of (await pairs(home)).entries()){
    const {prior,trial,before,after}=pair
    const {baseline,seal,evidence}=controls[i]
    for(const [mode,job,seam] of [['fit',trial,after],['plain',prior,before]]){
      assert.equal(job.seal.parent,seal.candidate)
      assert.equal(job.seal.original,seal.original)
      assert.deepEqual(evidence.report.receipt,job.input.evidence.reference.original)
      const {record,rows}=seam
      const clips={}
      for(const [name,views] of Object.entries({...job.clips,seam:seam.clips})){
        clips[name]=Object.fromEntries(Object.entries(views).map(([k,b])=>[k,b.toString('base64')]))
      }
      const packs=Object.fromEntries(['original','parent','candidate'].map(k=>[k,job.input[k].toString('base64')]))
      jobs.push({i,mode,title:record.title,packs,clips,seal:job.seal,evidence:job.input.evidence,
        focus:record.peak,rows,source:baseline.rows,parent:evidence.report.rows})
    }
  }
  return jobs
}
