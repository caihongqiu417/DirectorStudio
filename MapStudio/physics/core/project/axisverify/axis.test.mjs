import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pairs,bind,checkSeam,checkSurface,peak} from './load.mjs'

const home=process.env.SWIVEL_HOME
const source=home&&pairs(home)
const run=(name,fn)=>test(name,{skip:!home},async()=>fn(await source))

run('校正前后同一条退手轨及两侧蒙皮，实际腕点和腕姿保持',jobs=>{
  assert.equal(jobs.length,2)
  for(const [i,{trial,prior,ticks}] of jobs.entries()){
    const {frames,cut,skin,wrist}=trial.state.info
    assert.deepEqual([frames,cut,ticks.length],[52,24,[7,12][i]])
    assert(skin>8&&skin<10&&wrist<.001)
    for(const [job,expect] of [[prior,[9.67,8.14]],[trial,[5.67,4.64]]]){
      const data=job.input.evidence.native.data.native
      assert(Math.abs(peak(data.forearmWorldTwist)-expect[i])<.01)
    }
  }
})
run('复核同一机位的交线，保留反面增加及原有交叠',jobs=>{
  for(const [i,{trial,after}] of jobs.entries()){
    const t=after.record.peak
    const views=after.rows.filter(row=>row.tick===t).map(row=>row.view)
    assert.deepEqual(views.map(v=>v.pairs),i?[55,55,55,55]:[44,49,44,49])
    assert(views[1].visibleMm<views[0].visibleMm)
    if(!i)assert(views[3].visibleMm>views[2].visibleMm)
    assert.deepEqual(trial.input.evidence.alerts.map(a=>a.tick),i?[]:[16,31])
  }
})
run('拒绝换作品、过期的轴角文件和未核实的袖口记录',async jobs=>{
  const [{prior,trial,after},other]=jobs
  await assert.rejects(bind(other.prior,trial))
  await assert.rejects(bind(prior,{...trial,files:{...trial.files,twist:Buffer.from('{}')}}))
  assert.throws(()=>checkSeam(prior,after.record,after.rows))
  const rows=structuredClone(after.rows)
  rows[2].side=1
  assert.throws(()=>checkSeam(trial,after.record,rows))
  assert.throws(()=>checkSurface(trial,{source:prior.seal.candidate},'candidate'))
})
run('每版独立确认，拒绝交叉重开、过期确认与撤销后复用',jobs=>{
  for(const {prior,trial} of jobs){
    const s=trial.state
    assert.throws(()=>s.reopen(prior.input.candidate))
    const old=s.preview('candidate'),active=s.preview('parent')
    assert.throws(()=>s.commit(s.current,{...old,confirm:true}))
    s.commit(s.current,{...active,confirm:true})
    for(const k of ['candidate','undo','undo','redo']){
      const receipt=s.preview(k)
      s.commit(s.current,{...receipt,confirm:true})
      assert.throws(()=>s.commit(s.current,{...receipt,confirm:true}))
    }
    assert.equal(s.selected,'parent')
    assert.equal(prior.state.selected,'original')
    s.reopen(trial.input.original)
  }
})
