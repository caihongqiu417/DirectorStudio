import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {bindReports,choreograph,directTake,requestedResult,resolveWards} from '../sdk/director.mjs'
import {wardState} from '../app/ward.mjs'

const sample=JSON.parse(readFileSync(new URL('../examples/eclipse.take.json',import.meta.url),'utf8'))
function edit(take,index,patch){
  const cues=take.cues.map((c,i)=>i===index?{...c,director:{...c.director,...patch}}:c)
  return {...take,cues}
}
function report(index,result){
  const {actor,target,skill,frame}=sample.cues[index]
  const contactFrame=['hit','block'].includes(result)?frame+32:null
  return {index,actor,target,skill,result,releaseFrame:frame+19,contactFrame}
}

test('第十镜落空后末镜由护阵挡下，改回命中恢复原片，保留所有镜头的声音和动作',()=>{
  assert.equal(sample.cues.length,12)
  assert.equal(resolveWards(sample),sample)
  assert.deepEqual(directTake(sample),sample)
  const miss=edit(sample,9,{result:'miss'})
  const blocked=resolveWards(miss)
  assert.deepEqual(blocked,edit(miss,11,{result:'block',warded:true}))
  assert.equal(miss.cues[11].director.result,'hit')
  assert.equal(blocked.directions.find(d=>d.shot===12).result,'hit')
  assert.equal(resolveWards(blocked),blocked)
  const reopened=directTake(JSON.parse(JSON.stringify(blocked)))
  assert.deepEqual(reopened,blocked)
  const cue=reopened.cues[11]
  const at=cue.frame+Math.round(cue.director.arrival*reopened.fps)
  assert.equal(wardState(reopened,at).length,1)
  const {poses,b}=choreograph(reopened,at)
  assert.equal(poses[b].kinetics.kind,'brace')
  assert.equal(choreograph(reopened,reopened.frames-1).poses[b].down,0)
  const restored=resolveWards(edit(reopened,9,{result:'hit'}))
  assert.deepEqual(restored,sample)
  assert.equal(wardState(restored,at).length,0)
  assert.ok(choreograph(restored,restored.frames-1).poses[b].down>.95)
})

test('动作修改不丢失命中设定，主动改成普通格挡或落空后不再恢复',()=>{
  const guarded=directTake(edit(sample,9,{result:'block'}))
  const adjusted=directTake(edit(guarded,11,{leap:false,down:false}))
  assert.equal(requestedResult(adjusted.cues[11].director),'hit')
  assert.deepEqual(resolveWards(edit(adjusted,9,{result:'hit'})),edit(sample,11,{leap:false,down:false}))
  for(const result of ['block','miss','unknown']){
    const explicit=edit(guarded,11,{result})
    delete explicit.cues[11].director.warded
    const resolved=resolveWards(edit(explicit,9,{result:'hit'}))
    assert.equal(requestedResult(resolved.cues[11].director),result)
    assert.equal(resolved.cues[11].director.result,result)
    assert.equal(resolved.cues[11].director.warded,undefined)
  }
})

test('宿主命中、格挡、落空和未知结果优先，重报护阵者只重算后续预演',()=>{
  const protectedTake=bindReports(sample,[report(9,'miss')])
  assert.equal(protectedTake.cues[11].director.warded,true)
  const released=bindReports(protectedTake,[report(9,'hit')])
  assert.deepEqual(released.cues[11],sample.cues[11])
  const contact=report(9,'hit').contactFrame
  assert.ok(wardState(released,contact-1)[0].age<0)
  assert.equal(wardState(released,contact)[0].age,0)
  for(const result of ['hit','block','miss','unknown']){
    const bound=bindReports(protectedTake,[report(11,result)])
    const d=bound.cues[11].director
    assert.equal(d.result,result)
    assert.equal(d.source,'host')
    assert.equal(d.warded,undefined)
    assert.deepEqual(bindReports(bound,[report(9,'hit')]).cues[11],bound.cues[11])
    assert.deepEqual(bindReports(sample,[report(11,result),report(9,'miss')]),bound)
  }
})

test('连环护阵只被实际命中逐层解除，非技能和其他题材不触发',()=>{
  const cast=[{id:'p'},{id:'q',wardBy:'r'},{id:'r',wardBy:'s'},{id:'s'},{id:'u',wardBy:'r'}]
  const cues=['s','r','q','s','u','r','q','u'].map((target,i)=>({
    actor:'p',target,skill:i?'arc':'',director:{result:'hit',source:'stage'}
  }))
  const take={cast,cues,genre:'fantasy'}
  assert.deepEqual(resolveWards(take).cues.map(c=>c.director.result),
    ['hit','block','block','hit','block','hit','hit','hit'])
  const drama={...take,genre:'drama'}
  assert.equal(resolveWards(drama),drama)
})
