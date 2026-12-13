import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {applyBlock,blockValue,createBlockSkill,type BlockSlot} from '../sdk/blocks.js'
import {actorAt,emptyProject,projectSchema,type Project} from '../sdk/document.js'
import {createRuntime} from '../sdk/runtime.js'
import {formLibrary} from '../vfx/generator.js'

function fixture(){
  const p=emptyProject()
  p.skills=[createBlockSkill('初招'),createBlockSkill('后招')]
  p.skills[0].link={next:p.skills[1].id,when:'finish',wait:.2,passive:false}
  return p
}
const put=(p:Project,slot:BlockSlot,key:string)=>applyBlock(p,p.skills[0].id,slot,key)

test('新建的是单颗直线灵珠，无控制或命中绽放',()=>{
  const s=createBlockSkill('  清泉  ')
  assert.equal(s.name,'清泉')
  assert.notEqual(s.id,createBlockSkill('清泉').id)
  assert.deepEqual([s.count,s.shape,s.path,s.target,s.effect,s.impact],[1,'orb','line','enemy','none',false])
  assert.throws(()=>createBlockSkill(' '),/名称/)
  assert.throws(()=>createBlockSkill('泉'.repeat(43)),/名称/)
})

test('全部积木可写入并从工程回读，不修改原文档、其他技能或联动',()=>{
  const keys:Record<BlockSlot,string[]>={
    action:['cast','gather','leap','sweep'],
    shape:['wing','orb','ring','crystal','form0','form1','form5','form6'],
    path:['line','arc','home','return','orbit','sweep','field'],
    impact:['wave','bloom','spiral','shards','none'],
    status:['freeze','slow','root','haste','silence','none']
  }
  const p=fixture(),before=structuredClone(p)
  for(const slot of Object.keys(keys) as BlockSlot[]){
    for(const key of keys[slot]){
      const next=put(p,slot,key)
      const after=projectSchema.parse(JSON.parse(JSON.stringify(next)))
      assert.equal(blockValue(after.skills[0],slot),key)
      assert.deepEqual(next.skills[0].link,p.skills[0].link)
      assert.deepEqual(next.skills[1],p.skills[1])
    }
  }
  assert.deepEqual(p,before)
})

test('动作切换清除当前外部动作引用，保留附件和其他技能的引用',()=>{
  const p=fixture()
  p.motions=[{id:'move',filename:'take.glb',data:'YQ=='}]
  for(const s of p.skills)s.animation={source:'move',index:0,start:.1,end:.9,speed:1}
  assert.equal(blockValue(p.skills[0],'action'),'custom')
  const q=put(p,'action','cast')
  assert.equal(q.skills[0].animation,undefined)
  assert.equal(blockValue(q.skills[0],'action'),'cast')
  assert.deepEqual(q.motions,p.motions)
  assert.deepEqual(q.skills[1].animation,p.skills[1].animation)
  p.locks=[{id:p.skills[0].id,part:'action'}]
  assert.throws(()=>put(p,'action','cast'),/人物动作已锁定/)
})

test('自由造型逐参数匹配，切换时恢复可见性并隔离素材库',()=>{
  const p=fixture()
  p.skills[0].body=false
  assert.equal(blockValue(p.skills[0],'shape'),'custom')
  for(const i of [0,1,5,6]){
    const q=put(p,'shape','form'+i)
    const s=q.skills[0],original=structuredClone(formLibrary[i].form)
    assert.equal(s.body,true)
    assert.equal(s.shape,'custom')
    assert.deepEqual(s.form,original)
    s.form!.spin+=.01
    assert.deepEqual(formLibrary[i].form,original)
    assert.equal(blockValue(s,'shape'),'custom')
    const wing=put(q,'shape','wing').skills[0]
    assert.equal(wing.form,undefined)
    assert.equal(wing.shape,'wing')
  }
  const s=p.skills[0]
  Object.assign(s,{body:true,shape:'custom',form:formLibrary[2].form})
  assert.equal(blockValue(s,'shape'),'custom')
})

test('切换命中方式保留各阶段颜色、扩散范围和触发规则',()=>{
  const p=fixture(),s=p.skills[0]
  s.impact=true
  s.look={charge:'#aaccff',trail:'#ccff77',impact:'#7733aa'}
  p.locks=[{id:s.id,part:'action'},{id:s.id,part:'trail'}]
  assert.equal(blockValue(s,'impact'),'bloom')
  const q=put(p,'impact','spiral')
  assert.deepEqual(q.skills[0].look,{...s.look,burst:'spiral'})
  const hidden=put(q,'impact','none').skills[0]
  assert.equal(hidden.impact,false)
  assert.equal(blockValue(hidden,'impact'),'none')
  assert.deepEqual(hidden.look,q.skills[0].look)
  assert.deepEqual([hidden.area,hidden.radius,hidden.link],[s.area,s.radius,s.link])
  p.locks.push({id:s.id,part:'impact'})
  assert.throws(()=>put(p,'impact','wave'),/命中反馈已锁定/)
})

test('环绕、加速和控制按实际目标联动，内核确认加速自己、冻结对方',async()=>{
  const p=fixture()
  p.actors=[actorAt(1,'a',0,0,0),actorAt(2,'b',1,3,0)]
  const runtime=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
  const orbit=put(p,'path','orbit')
  assert.equal(orbit.skills[0].target,'self')
  assert.equal(put(orbit,'path','return').skills[0].target,'enemy')
  const buff=put(p,'status','haste'),s=buff.skills[0]
  assert.deepEqual([s.target,s.path],['self','orbit'])
  const origin={x:0,y:1,z:0}
  const a=runtime.sample(s,buff.actors,s.release+.1,origin,buff.aim)
  assert.equal(a.shots.length,1)
  assert.deepEqual(a.statuses.map(x=>[x.target,x.effect,x.active]),[[1,'haste',true]])
  assert.throws(()=>put(buff,'path','arc'),/先移除自身加速/)
  const line=put(put(buff,'status','none'),'path','line').skills[0]
  assert.deepEqual([line.target,line.path,line.effect],['enemy','line','none'])
  const freeze=put(buff,'status','freeze'),f=freeze.skills[0]
  assert.deepEqual([f.path,f.target],['orbit','enemy'])
  const b=runtime.sample(f,freeze.actors,f.release+1,origin,freeze.aim)
  assert.deepEqual(b.statuses.map(x=>[x.target,x.effect,x.active]),[[2,'freeze',true]])
  for(const key of ['slow','silence','root','freeze']){
    const control=put(p,'status',key)
    assert.equal(put(control,'path','orbit').skills[0].target,'enemy')
  }
})

test('状态显示与控制独立，非自身路线保留已有友方和地面目标',()=>{
  const p=fixture(),s=p.skills[0]
  s.status=false
  s.effect='root'
  assert.equal(blockValue(s,'status'),'root')
  assert.equal(put(p,'status','slow').skills[0].status,true)
  for(const target of ['ally','ground'] as const){
    s.target=target
    assert.equal(put(p,'path','home').skills[0].target,target)
    assert.equal(put(p,'status','silence').skills[0].target,'enemy')
  }
})

test('近身光弧和脚下法阵使用自身中心，状态积木不会切回飞行',()=>{
  const p=fixture()
  p.skills[0].prop='fan'
  const orbit=put(p,'path','orbit')
  for(const pattern of ['sweep','field']){
    const local=put(orbit,'path',pattern),s=local.skills[0]
    assert.deepEqual([s.pattern,s.path,s.target,s.area,s.prop],[pattern,'line','self',2.6,'fan'])
    for(const key of ['freeze','slow','silence','root','haste','none']){
      const state=put(local,'status',key).skills[0]
      assert.deepEqual([state.effect,state.target,state.path,state.pattern],[key,'self','line',pattern])
      assert.equal(blockValue(state,'path'),pattern)
    }
    s.area=4.5
    const other=put(local,'path',pattern==='field'?'sweep':'field')
    assert.equal(other.skills[0].area,4.5)
    const normal=put(put(other,'status','freeze'),'path','home').skills[0]
    assert.deepEqual([normal.pattern,normal.path,normal.target,normal.area,normal.effect],
      [undefined,'home','enemy',.9,'freeze'])
    const self=put(put(local,'status','haste'),'path','orbit').skills[0]
    assert.deepEqual([self.pattern,self.path,self.target,self.area],[undefined,'orbit','self',.9])
  }
})

test('近身模式写入轨迹、释放目标和范围时分别检查已有锁',()=>{
  for(const part of ['trail','casting','impact'] as const){
    const p=fixture()
    p.locks=[{id:p.skills[0].id,part}]
    const before=structuredClone(p)
    assert.throws(()=>put(p,'path','field'),/已锁定/)
    assert.deepEqual(p,before)
  }
  const p=put(fixture(),'status','freeze')
  p.locks=[{id:p.skills[0].id,part:'status'}]
  assert.equal(put(p,'path','sweep').skills[0].effect,'freeze')
})

test('跨类别联动逐项检查锁，任一冲突时不部分写回',()=>{
  for(const part of ['status','trail','casting'] as const){
    const p=fixture()
    p.locks=[{id:p.skills[0].id,part}]
    const before=structuredClone(p)
    assert.throws(()=>put(p,'status','haste'),/已锁定/)
    assert.deepEqual(p,before)
  }
  const p=fixture()
  p.locks=[{id:p.skills[0].id,part:'casting'},{id:p.skills[0].id,part:'body'}]
  assert.throws(()=>put(p,'path','orbit'),/释放规则已锁定/)
  assert.throws(()=>put(p,'shape','form5'),/主体造型已锁定/)
  assert.equal(put(p,'path','arc').skills[0].path,'arc')
})

test('拒绝不存在的技能、非法组合和带悬空引用的工程',()=>{
  const p=fixture()
  assert.throws(()=>applyBlock(p,'missing','path','arc'),/没有选中的技能/)
  for(const key of ['form2','form01','constructor','__proto__','custom','orbit'])
    assert.throws(()=>put(p,'shape',key),/未知/)
  assert.throws(()=>put(p,'impact','freeze'),/未知/)
  assert.throws(()=>put(p,'invalid' as BlockSlot,'none'),/未知/)
  p.skills.pop()
  assert.throws(()=>put(p,'shape','wing'),/解除.*联动/)
})
