import {test} from 'node:test'
import assert from 'node:assert/strict'
import {literals,resolveProposal,modelRequest,createSkill,modify,emptyProject,findForm} from '../sdk/index.js'
test('新增形体按可组合结构检索和生成，飞行数量与叶片数分别处理',()=>{
  const base=createSkill()
  const input={text:'双手施放两枚螺旋镂空的九片花瓣，三层花瓣',creating:true,base}
  const {values}=resolveProposal(input,[],'test')
  assert.equal(values.shape,'custom')
  assert.equal(values.count,2)
  assert.equal(values.hand,'center')
  assert.equal(values.form?.count,9)
  assert.equal(values.form?.core,'empty')
  assert.equal(values.form?.layers,3)
  assert.equal(values.form?.symmetry,'spiral')
  assert.equal(values.stacks,undefined)
  assert.equal(findForm(values.form!),undefined)
  const p={...emptyProject(),skills:[base]}
  const next=modify(p,base.id,values)
  assert.equal(next.skills[0].form?.count,9)
  assert.equal(base.form,undefined)
})
test('造型锁定时模型只收到当前分组字段，越权修改无法写入',()=>{
  const input={text:'放慢起势',creating:false,base:createSkill(),only:'action' as const}
  const data=modelRequest(input)
  const options=data.schema.properties.changes.items.properties.field.enum
  assert.ok(!options.includes('form.count'))
  const {values}=resolveProposal(input,[{field:'form.blade',value:'plate'},{field:'color',value:'#aaaaaa'},{field:'release',value:'1.3'}],'local')
  assert.deepEqual(values,{release:1.3})
})
test('尾迹延长 0.5 秒时不会被模型猜测的数值覆盖',()=>{
  const input={text:'只把尾迹延长半秒',creating:false,base:createSkill()}
  assert.equal(literals(input).trail,1)
  const r=resolveProposal(input,[{field:'trail',value:'3'}],'test')
  assert.deepEqual(r.values,{trail:1})
  assert.deepEqual(r.notes,[])
})
