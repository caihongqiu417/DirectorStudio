import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sha,bytesOf} from '../pack.mjs'
import {openReview} from './review.mjs'
import {shoulders} from './load.mjs'

const home=process.env.SWIVEL_HOME
const data=home&&shoulders(home)
test('原件到缓转再到肩带跟随，逐步确认、取消、重开和撤销',{skip:!home},async()=>{
  const jobs=await data
  for(const [i,{state:s,seal,input}] of jobs.entries()){
    assert.deepEqual(s.info.lift,i?[28,29,30,31,32,33,34]:[28,29,30,31])
    assert(s.info.skin>.8&&s.info.skin<.86)
    assert.deepEqual(input.evidence.alerts.map(a=>a.tick),i?[28,30]:[29,30])
    assert.throws(()=>s.reopen(jobs[1-i].input.candidate))
    s.cancel(s.preview('candidate').token)
    assert.equal(s.selected,'original')
    for(const [action,version] of [['parent','parent'],['candidate','candidate'],['undo','parent'],
      ['undo','original'],['redo','parent'],['redo','candidate']]){
      const p=s.preview(action)
      assert.throws(()=>s.commit(s.current,p))
      assert.throws(()=>s.commit(input[version],{...p,confirm:true}))
      const bytes=s.commit(s.current,{...p,confirm:true})
      assert.equal(await sha(bytes),seal[version])
      assert.throws(()=>s.commit(s.current,{...p,confirm:true}))
    }
    s.reopen(input.candidate)
    assert.equal(s.canUndo,true)
    s.reopen(input.original)
    assert.equal(s.canUndo,false)
  }
})
test('更换对照、遗漏前臂、未计划的手部变化均不能另存',{skip:!home},async()=>{
  const [a,b]=await data
  await assert.rejects(openReview({...a.input,parent:b.input.parent},a.seal))
  for(const mutate of [e=>e.cover.trial.skipped++,e=>e.native.proof.data.change.wristMm[30]=1,
    e=>e.reference.rows[29].ownerSame=false,e=>e.report.rows[31].hands[0].bendDeg+=1]){
    const input=structuredClone(a.input)
    mutate(input.evidence)
    const seal={...a.seal,evidence:await sha(bytesOf(input.evidence))}
    await assert.rejects(openReview(input,seal))
  }
})
