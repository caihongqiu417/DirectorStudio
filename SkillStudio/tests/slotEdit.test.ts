import test from 'node:test'
import assert from 'node:assert/strict'
import {createSkill,emptyProject,projectSchema,type Project} from '../sdk/document.js'
import {bindSlot,composeSlots,unbindSlot} from '../sdk/loadout.js'
import {slotEdit} from '../sdk/slotEdit.js'

const initial=(...names:string[]):Project=>({...emptyProject(),skills:names.map(name=>createSkill(name))})
function edit(p:Project,text:string,selection?:string){
  const before=structuredClone(p)
  const result=slotEdit(p,text,selection)
  assert.ok(result,text)
  assert.deepEqual(p,before,'解析过程中不能直接修改输入工程')
  const {project,selectedId}=result
  assert.ok(project.skills.some(s=>s.id===selectedId))
  assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(project))),project)
  return result
}
function rejects(p:Project,text:string,reason:RegExp,selection?:string){
  const before=structuredClone(p)
  assert.throws(()=>slotEdit(p,text,selection),reason,text)
  assert.deepEqual(p,before,'无法确定目标时保留原工程')
}

test('同类多个入口要求明确选择，指定槽编号后仍可按任意顺序编排',()=>{
  const source=initial('晨星','落雨','晚风')
  const {project:p}=edit(source,'普攻用晨星，普攻用落雨，技能用晚风')
  const [one,two,skill]=p.slots!
  assert.deepEqual(p.slots!.map(s=>s.role),['basic','basic','skill'])
  assert.deepEqual(p.slots!.map(s=>s.entry),source.skills.map(s=>s.id))
  rejects(p,'普攻接技能',/多个普攻|选择.*普攻/)
  rejects(p,'把普攻换成晚风',/多个普攻|选择.*普攻/,two.entry)
  const choice=composeSlots(p,[two.id,skill.id,one.id,two.id])
  assert.deepEqual(choice.skills.slice(3).map(q=>q.name),['落雨','晚风','晨星','落雨'])
  assert.deepEqual(choice.slots,p.slots)
  assert.deepEqual(choice.skills.slice(0,3),source.skills)
})

test('同一原节点可跨槽引用，换绑其中一栏不移动其他绑定或原节点',()=>{
  const source=initial('风铃','月影')
  const [a,b]=source.skills
  const {project:p,selectedId}=edit(source,'普攻用风铃，技能用风铃，大招用风铃')
  assert.equal(selectedId,a.id)
  assert.deepEqual(p.skills,source.skills)
  assert.equal(new Set(p.slots!.map(s=>s.id)).size,3)
  assert.deepEqual(p.slots!.map(s=>s.entry),[a.id,a.id,a.id])
  const {project:next}=edit(p,'把技能换成月影')
  assert.deepEqual(next.skills,p.skills)
  assert.deepEqual(next.slots!.map(s=>s.id),p.slots!.map(s=>s.id))
  assert.deepEqual(next.slots!.map(s=>s.entry),[a.id,b.id,a.id])
  const removed=unbindSlot(next,next.slots![0].id)
  assert.deepEqual(removed.slots,next.slots!.slice(1))
  assert.deepEqual(removed.skills,source.skills)
})

test('当前动作指代已选节点，显示原名，失去选择时要求重新指定',()=>{
  const p=initial('旧入口','暮色回环')
  const selected=p.skills[1]
  for(const text of ['技能用当前动作','把当前动作设为技能','技能用选中的节点','技能用这招']){
    const {project,selectedId}=edit(p,text,selected.id)
    assert.equal(selectedId,selected.id)
    assert.equal(project.slots![0].entry,selected.id)
    assert.equal(project.slots![0].name,selected.name,text)
    assert.deepEqual(project.skills,p.skills)
  }
  rejects(p,'技能用当前动作',/选中|选择|指定/)
  rejects(p,'把当前动作设为技能',/选中|选择|指定/,createSkill().id)
})

test('同名节点优先已选对象，无关选择或无选择都不能默取第一项',()=>{
  const p=initial('流萤','流萤','映雪')
  const [a,b,other]=p.skills
  const {project,selectedId}=edit(p,'技能用流萤',b.id)
  assert.equal(selectedId,b.id)
  assert.equal(project.slots![0].entry,b.id)
  const chosen=edit(project,'大招用流萤',a.id)
  assert.deepEqual(chosen.project.slots!.map(s=>s.entry),[b.id,a.id])
  rejects(p,'技能用流萤',/同名|多个|选择|选中/)
  rejects(p,'普攻用映雪，大招用流萤',/同名|多个|选择|选中/,other.id)
  rejects(chosen.project,'普攻用流萤',/同名|多个|选择|选中/)
})

test('同名副本排在最前也能认出唯一原稿，多个槽指向同一原稿按一个对象计',()=>{
  const source=initial('晴光','静水')
  const original=source.skills[0]
  const bound=bindSlot(bindSlot(source,original.id,'basic'),original.id,'skill')
  const {project:p}=edit(bound,'技能接普攻')
  const copies=p.skills.slice(2)
  const reordered={...p,skills:[...copies,...source.skills]}
  const inferred=edit(reordered,'大招用晴光',source.skills[1].id)
  assert.equal(inferred.selectedId,original.id)
  assert.equal(inferred.project.slots!.at(-1)!.entry,original.id)
  assert.deepEqual(inferred.project.skills,reordered.skills)
  const explicit=edit(reordered,'大招用晴光',copies[1].id)
  assert.equal(explicit.project.slots!.at(-1)!.entry,copies[1].id)
})

test('角色类别不限定动作，任意次序接招保留位移、被动分支，注销只解除引用',()=>{
  const {project:p}=edit(emptyProject(),'普攻用重击，技能用穿身再回到原地，大招用上挑击飞')
  const {project:q,selectedId}=edit(p,'大招接普攻然后技能接大招')
  const copies=q.skills.slice(p.skills.length),ids=copies.map(s=>s.id)
  assert.equal(selectedId,ids[0])
  assert.equal(q.previewEntry,ids[0])
  assert.equal(new Set(q.skills.map(s=>s.id)).size,q.skills.length)
  assert.deepEqual(q.skills.slice(0,p.skills.length),p.skills)
  assert.deepEqual(copies.map(s=>{
    const b=q.graph!.behaviors?.[s.id]
    return b?.kind==='dash'?b.travel:b?.kind??s.melee?.kind
  }),['rising','launch','heavy','through','return','rising','launch'])
  const links=q.graph!.edges.filter(e=>ids.includes(e.from)||ids.includes(e.to))
    .map(e=>[ids.indexOf(e.from),ids.indexOf(e.to),e.when,e.passive,e.wait]).sort()
  assert.deepEqual(links,[
    [0,1,'contact',true,0],[0,2,'finish',false,0],[2,3,'finish',false,0],
    [3,4,'finish',false,0],[4,5,'finish',false,0],[5,6,'contact',true,0]
  ])
  const slot=q.slots!.find(s=>s.role==='ultimate')!
  const unbound=unbindSlot(q,slot.id)
  assert.deepEqual(unbound,{...q,slots:q.slots!.filter(s=>s.id!==slot.id)})
  rejects(unbound,'大招接普攻',/还没装入大招|没有.*大招/)
  assert.throws(()=>unbindSlot(unbound,slot.id),/找不到/)
})

test('没有技能栏时保留普通创作入口，缺失的明确大招需要先绑定',()=>{
  const p=emptyProject()
  for(const text of ['普攻接技能','先突进再接横扫','两下普攻','技能用起来太慢','技能改为红色'])
    assert.equal(slotEdit(p,text),undefined,text)
  rejects(p,'大招接普攻',/还没装入大招|没有.*大招/)
})
