import {test} from 'node:test'
import assert from 'node:assert/strict'
import {controls,edited} from '../studio/edit.mjs'
import {gradeGap,legGap} from '../studio/bake.mjs'

const id='walking'
const project={format:'cine/take@1',fps:24,metadata:{grade:{id},levelWalk:{}},systems:{
  actors:{floor:null,tracks:{[id]:{contacts:[],rig:{heel:.04,toe:.025}}}},
  rigid:{bodies:[],hz:144,proxies:['Right','Left'].flatMap(side=>[
    {id:side+'-ankle',actor:id,joint:side+'Foot',radius:.04},
    {id:side+'-calf',actor:id,joint:side+'Shin',end:side+'Foot',radius:.042}])}
},frames:[0,1,2].map(()=>({actors:[{id,joints:{
  RightShin:[0,.5,0],RightFoot:[0,.1,0],RightToes:[.14,.1,0],
  LeftShin:[0,.5,.25],LeftFoot:[0,.1,.25],LeftToes:[.14,.1,.25]
},rotations:{LeftFoot:[0,0,0,1],RightFoot:[0,0,0,1]}}]}))}

test('保持原路试鞋底，确认后的数据重开不能叠第二层脚掌',()=>{
  const before=structuredClone(project)
  const action=controls(project).find(c=>c.action==='sole')
  assert(action)
  const control={...action,value:[0,0,0]}
  const next=edited(project,control)
  assert.deepEqual(project,before)
  assert.deepEqual(next.frames,before.frames)
  assert.equal(next.systems.rigid.hz,192)
  const copy=JSON.parse(JSON.stringify(next))
  assert(!controls(copy).some(c=>c.action==='sole'))
  const calf=controls(copy).find(c=>c.action==='calf')
  assert(calf)
  const adjusted=edited(copy,calf)
  assert(!controls(adjusted).some(c=>c.action==='calf'))
  assert.deepEqual(adjusted.frames,copy.frames)
  assert.deepEqual(adjusted.metadata.legAdjustment.diagnostics[0].after,[28,12])
  assert.throws(()=>edited(copy,control),/绑定/)
  assert.throws(()=>edited(project,{...control,value:[NaN,0,0]}),/走位/)
})

test('脚跟和脚尖都在盒外时仍能量到小腿或脚掌中段相交',()=>{
  const box={mode:'dynamic',shape:{type:'box',size:[.01,.03,.06]},rotation:[0,0,0,1],position:[0,.3,0]}
  const {actors}=project.frames[0]
  assert(gradeGap(project,actors,[box]).gap>0)
  const gap=legGap(project,actors,[box])
  assert.equal(gap.label,'右小腿')
  assert(Math.abs(gap.gap+.047)<1e-6)
  box.position=[.07,.1,0]
  assert(gradeGap(project,actors,[box]).gap>0)
  assert.equal(legGap(project,actors,[box]).label,'右脚掌')
  assert(legGap(project,actors,[box]).gap<0)
  assert.equal(legGap(project,actors,[{...box,ground:true}]),null)
})
