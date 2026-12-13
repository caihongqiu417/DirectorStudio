import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyProject, Session, type Project} from '../../sdk/document.js'
import {fighterEdit} from '../../sdk/fighter.js'
import {bindSlot,composeSlots} from '../../sdk/loadout.js'
import {parseSlots} from './index.js'

// 测试工程每一类只有一个入口。真实宿主遇到同类多项时需要用户选区。
function candidate(p:Project,text:string) {
  const intent=parseSlots(text)
  assert.ok(intent)
  if(intent.type==='combo'){
    const ids=intent.roles.map(role=>p.slots!.find(slot=>slot.role===role)!.id)
    return composeSlots(p,ids)
  }
  for(const item of intent.items){
    const made=fighterEdit(p,item.text)
    assert.ok(made,item.text)
    const old=p.slots?.find(slot=>slot.role===item.role)
    p=bindSlot(made.project,made.selectedId,item.role,item.text,old?.id)
  }
  return p
}

test('空工程装配，再从上次预览换绑、组合和重开',()=>{
  const session=new Session(emptyProject())
  const equipped=candidate(session.current,'普攻用普攻，技能用上挑击飞，大招用重击接横扫')
  session.propose(equipped)
  assert.deepEqual(equipped.slots?.map(slot=>slot.role),['basic','skill','ultimate'])
  assert.equal(equipped.skills.length,5)
  const replaced=candidate(session.current,'把大招换成穿身再回到原地')
  session.propose(replaced)
  assert.equal(session.accepted.skills.length,0)
  assert.deepEqual(replaced.slots?.slice(0,2),equipped.slots?.slice(0,2))
  assert.equal(replaced.slots![2].id,equipped.slots![2].id)
  assert.notEqual(replaced.slots![2].entry,equipped.slots![2].entry)
  assert.deepEqual(replaced.skills.slice(0,5),equipped.skills)
  session.accept()
  const baseline=structuredClone(session.accepted)
  const combo=candidate(session.current,'普攻技能普攻大招')
  const copies=combo.skills.slice(baseline.skills.length)
  assert.deepEqual(copies.map(s=>s.name),[0,1,2,0,5,6].map(i=>baseline.skills[i].name))
  assert.equal(new Set(combo.skills.map(s=>s.id)).size,combo.skills.length)
  assert.equal(combo.graph?.behaviors?.[copies[2].id].kind,'launch')
  assert.deepEqual(combo.slots,baseline.slots)
  session.propose(combo)
  session.cancel()
  assert.deepEqual(session.current,baseline)
  session.propose(combo)
  session.accept()
  const reopened=new Session(JSON.parse(JSON.stringify(session.accepted)))
  assert.deepEqual(reopened.current,combo)
  session.undo()
  assert.deepEqual(session.current,baseline)
})
