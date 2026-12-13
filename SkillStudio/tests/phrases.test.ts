import {test} from 'node:test'
import assert from 'node:assert/strict'
import {describeChain,literals,createSkill,modify,emptyProject,resolveProposal,changes} from '../sdk/index.js'

test('量词关联释放事件，名称长度、花瓣数量和目标数互不抢占，模型不能随意关特效',()=>{
  const input={text:'给它起一个四字的名字，抬手后依次飞出五枚棱晶，面向两个对手，纯特效',base:createSkill(),creating:true}
  const raw=[{field:'name',value:'星落'},{field:'count',value:'1'},{field:'body',value:'false'},{field:'impact',value:'false'},{field:'mark',value:'星落印记'}]
  const {values,notes}=resolveProposal(input,raw,'test')
  assert.equal(values.count,5);assert.equal(values.effect,'none')
  for(const key of ['body','impact','mark'])assert.ok(!Object.hasOwn(values,key))
  assert.equal(values.name,'星落棱晶')
  assert.equal(notes.length,1)
  assert.equal(literals({...input,text:'一个技能里召唤九片花瓣组成的三个星环'}).count,3)
  assert.equal(literals({...input,text:'追踪两个敌人'}).count,undefined)
})

test('第一段、命中被动与收势主动是三份完整、可修改的技能',()=>{
  const q=describeChain('先横扫放出十二枚金色棱晶，追踪对手并定身两秒，命中后自动生成一圈紫色星环环绕自己并加速，然后腾空向地面放出一颗赤色灵珠')!
  assert.equal(q.length,3)
  assert.equal(q[0].count,12)
  assert.equal(q[0].effect,'root')
  assert.equal(q[0].target,'enemy')
  assert.deepEqual(q[0].link,{next:q[1].id,when:'contact',passive:true,wait:0})
  assert.equal(q[1].shape,'ring')
  assert.equal(q[1].count,1)
  assert.equal(q[1].effect,'haste')
  assert.equal(q[1].target,'self')
  assert.equal(q[2].target,'ground')
  assert.equal(q[2].action,'leap')
  assert.deepEqual(q[1].link,{next:q[2].id,when:'finish',passive:false,wait:0})
  assert.equal(describeChain('发出两颗球，命中后冻结三秒'),undefined)
  assert.equal(describeChain('聚气蓝色灵珠，落空后等半秒召唤红色星环')![0].link?.wait,.5)
})
test('蓄力、主色、边缘、拖尾、命中能独立修改和锁定',()=>{
  const base=createSkill()
  const input={base,creating:false,text:'蓝色灵珠，金色拖尾，白色边缘，蓄力时紫色，命中变成红色涟漪'}
  const v=literals(input)
  assert.equal(v.color,'#428dff')
  assert.equal(v.accent,'#edffff')
  assert.deepEqual(v.look,{charge:'#b285ff',trail:'#ffc25c',impact:'#ff404b',burst:'wave'})
  const proposal=resolveProposal(input,[],'test')
  assert.deepEqual(proposal.values.look,v.look)
  const s={...base,...v}
  assert.deepEqual(literals({...input,base:s,only:'trail',text:'改成青色拖尾，白色命中'}),{look:{...s.look,trail:'#4dfae1'}})
  assert.ok(changes(base,s).includes('impact'))
  const p=emptyProject()
  p.skills.push(s);p.locks.push({id:s.id,part:'impact'})
  assert.throws(()=>modify(p,s.id,{look:{}}),/锁定/)
  assert.equal(modify(p,s.id,{look:{...s.look,trail:'#ffffff'}}).skills[0].look?.impact,s.look?.impact)
})
