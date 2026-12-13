import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createSkill,emptyProject,projectSchema,Session,type Project} from '../sdk/document.js'
import {editSteps,stepsOf,type StepEdit} from '../sdk/steps.js'

// X→Y is a second group interleaved with A→B→C in the document.
function fixture(){
  const p=emptyProject()
  const [x,a,y,b,c]=p.skills=['x','a','y','b','c'].map(id=>createSkill(id,id))
  x.link={next:y.id,when:'release',wait:1,passive:false}
  a.link={next:b.id,when:'contact',wait:.15,passive:true}
  b.link={next:c.id,when:'miss',wait:.55,passive:false}
  return p
}
const ids=(p:Project)=>p.skills.map(s=>s.id)
const chain=(p:Project,root='a')=>stepsOf(p,root).skills
const rules=(p:Project,root='a')=>chain(p,root).map(s=>s.link)
const finish=(next:string)=>({next,when:'finish' as const,wait:0,passive:false})

test('按链接展开，标记链外入口和回环，缺失首招可安全呈现',()=>{
  const p=fixture()
  const [x,a,y,b,c]=p.skills
  p.skills=[c,y,b,x,a]
  assert.deepEqual(stepsOf(p,'a'),{skills:[a,b,c],cycle:false,shared:false})
  assert.deepEqual(stepsOf(p,'b'),{skills:[b,c],cycle:false,shared:true})
  assert.deepEqual(stepsOf(p,'missing'),{skills:[],cycle:false,shared:false})
  x.link=finish('c')
  c.link=finish('b')
  assert.deepEqual(stepsOf(p,'a'),{skills:[a,b,c],cycle:true,shared:true})
  y.link=finish('y')
  assert.deepEqual(stepsOf(p,'y'),{skills:[y],cycle:true,shared:false})
})

test('移动首尾会变更首招，条件留在接招槽位，其他链保留原位置',()=>{
  const p=fixture(),before=structuredClone(p)
  const r=editSteps(p,'a',{action:'move',id:'c',to:0})
  assert.equal(r.root,'c')
  assert.equal(r.selected,'c')
  assert.deepEqual(ids(r.project),['x','c','y','a','b'])
  assert.deepEqual(chain(r.project,'x'),chain(p,'x'))
  assert.deepEqual(rules(r.project,'c'),[
    {next:'a',when:'contact',wait:.15,passive:true},
    {next:'b',when:'miss',wait:.55,passive:false},undefined])
  assert.deepEqual(p,before)
  assert.deepEqual(editSteps(r.project,'c',{action:'move',id:'c',to:2}).project,p)
})

test('插入新增主动收势边，原条件顺移，删除中间一步后可还原',()=>{
  const p=fixture()
  const r=editSteps(p,'a',{action:'insert',after:'a',skill:createSkill('新招','n')})
  assert.equal(r.root,'a')
  assert.equal(r.selected,'n')
  assert.deepEqual(ids(r.project),['x','a','n','y','b','c'])
  assert.deepEqual(rules(r.project),[finish('n'),...rules(p)])
  const undone=editSteps(r.project,'a',{action:'remove',id:'n'})
  assert.equal(undone.selected,'b')
  assert.deepEqual(undone.project,p)
  const append=editSteps(p,'a',{action:'insert',after:'c',skill:createSkill('尾招','n')})
  assert.deepEqual(rules(append.project),[...rules(p).slice(0,2),finish('n'),undefined])
})

test('复制保留导入动作引用与锁，嵌套数据可分开编辑',()=>{
  const p=fixture()
  p.motions=[{id:'dance',filename:'take.bvh',data:'YQ=='}]
  const b=p.skills[3]
  b.animation={source:'dance',index:0,start:.2,end:1.9,speed:1}
  b.look={trail:'#ae0110'}
  p.locks=[{id:'b',part:'action'},{id:'b',part:'body'},{id:'x',part:'status'}]
  const r=editSteps(p,'a',{action:'duplicate',id:'b'})
  const [,,copy]=chain(r.project)
  assert.equal(copy.id,r.selected)
  assert.notEqual(copy.id,b.id)
  assert.deepEqual(ids(r.project),['x','a','y','b',copy.id,'c'])
  assert.deepEqual(rules(r.project),[p.skills[1].link,finish(copy.id),b.link,undefined])
  assert.deepEqual(copy.animation,b.animation)
  assert.deepEqual(r.project.motions,p.motions)
  assert.deepEqual(r.project.locks,[...p.locks,{id:copy.id,part:'action'},{id:copy.id,part:'body'}])
  copy.look!.trail='#000000'
  assert.equal(chain(r.project)[1].look!.trail,'#ae0110')
  assert.equal(b.look!.trail,'#ae0110')
})

test('删首选新首，删尾选前招，保留末步，支持预览和撤销',()=>{
  const p=fixture(),session=new Session(p)
  const head=editSteps(p,'a',{action:'remove',id:'a'})
  assert.equal(head.root,'b')
  assert.equal(head.selected,'b')
  assert.deepEqual(rules(head.project,'b'),rules(p).slice(1))
  session.propose(head.project)
  assert.deepEqual(session.accepted,p)
  session.accept()
  const tail=editSteps(session.current,'b',{action:'remove',id:'c'})
  assert.equal(tail.selected,'b')
  assert.deepEqual(rules(tail.project,'b'),[undefined])
  assert.throws(()=>editSteps(tail.project,'b',{action:'remove',id:'b'}),/只剩一步/)
  session.undo()
  assert.deepEqual(session.current,p)
})

test('循环和共享只读，任何操作都不能暗改其他链',()=>{
  const edits:StepEdit[]=[{action:'move',id:'b',to:0},{action:'remove',id:'a'},
    {action:'duplicate',id:'b'},{action:'insert',after:'c',skill:createSkill()}]
  for(const id of ['a','b','c']){
    const p=fixture()
    p.skills[0].link=finish(id)
    const before=structuredClone(p)
    for(const op of edits)assert.throws(()=>editSteps(p,'a',op),/共享/)
    assert.deepEqual(p,before)
  }
  const loop=fixture()
  loop.skills[4].link=finish('a')
  for(const op of edits)assert.throws(()=>editSteps(loop,'a',op),/循环/)
})

test('删除任意被锁步骤或改写被锁释放规则都被拒绝，未改动的锁不阻塞',()=>{
  const p=fixture()
  p.locks=[{id:'a',part:'casting'},{id:'c',part:'body'}]
  const before=structuredClone(p)
  assert.throws(()=>editSteps(p,'a',{action:'remove',id:'c'}),/锁定/)
  assert.throws(()=>editSteps(p,'a',{action:'remove',id:'b'}),/释放规则/)
  assert.throws(()=>editSteps(p,'a',{action:'move',id:'b',to:2}),/释放规则/)
  assert.throws(()=>editSteps(p,'a',{action:'duplicate',id:'a'}),/释放规则/)
  assert.deepEqual(p,before)
  const r=editSteps(p,'a',{action:'insert',after:'b',skill:createSkill()})
  assert.deepEqual(r.project.locks,p.locks)
})

test('越界、外组、重复、断链、缺失动作和容量冲突不写回',()=>{
  const p=fixture()
  for(const to of [-1,3,1.1,NaN])assert.throws(()=>editSteps(p,'a',{action:'move',id:'b',to}),/范围/)
  assert.throws(()=>editSteps(p,'z',{action:'duplicate',id:'a'}),/找不到/)
  assert.throws(()=>editSteps(p,'a',{action:'remove',id:'x'}),/不在/)
  const add=(skill=createSkill())=>editSteps(p,'a',{action:'insert',after:'a',skill})
  assert.throws(()=>add(p.skills[0]),/编号/)
  assert.throws(()=>add({...createSkill(),link:finish('x')}),/未联动/)
  assert.throws(()=>add({...createSkill(),animation:{source:'missing',index:0,start:0,end:1,speed:1}}),/缺少导入动作/)
  const broken=fixture()
  broken.skills[4].link=finish('missing')
  assert.throws(()=>editSteps(broken,'a',{action:'remove',id:'a'}),/不存在/)
  for(let i=p.skills.length;i<16;i++)p.skills.push(createSkill())
  assert.throws(()=>add(),/16/)
  assert.throws(()=>editSteps(p,'a',{action:'duplicate',id:'b'}),/16/)
  assert.equal(projectSchema.parse(p).skills.length,16)
})
