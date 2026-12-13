import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Session,changes,emptyProject,modify,projectSchema,pt,type Project} from '../sdk/document.js'
import {createRuntime} from '../sdk/runtime.js'
import {buildSequence} from '../sdk/kit.js'
import {exportPack,readPack} from '../sdk/pack.js'
import {followup} from '../sdk/followup.js'
import {choreograph} from '../sdk/choreography.js'

const charge='我想要一个重击蓄力的技能，蓄力的时候显示技能范围，蓄力完击飞一点范围内其他英雄。'
const turn='我想要一个类似亚瑟的转圈圈的技能'
const bytes=await readFile(new URL('../public/runtime.wasm',import.meta.url))
const runtime=await createRuntime(bytes)
const preview=(p:Project,id=p.skills[0].id)=>buildSequence(runtime,p.skills,id,p.actors,(_s,_t,actors)=>({
  aim:p.aim,origins:[{...actors[0].pos,y:1}]
}),p.graph?.edges,p.graph?.behaviors)
const launchOf=(p:Project)=>{
  const move=p.graph!.behaviors![p.skills[1].id]
  assert.equal(move.kind,'launch')
  if(move.kind!=='launch')throw Error('缺少击飞')
  return move
}
async function reopen(p:Project){
  const file=projectSchema.parse(JSON.parse(JSON.stringify(p)))
  assert.deepEqual(file,p)
  const pack=await readPack(await exportPack(file,bytes),bytes)
  assert.deepEqual(pack.project,file)
  return pack.project
}

test('空白 → 蓄力重击 → 这个击飞太多了 → 蓄力时间太长了，保留上一次预览、可撤销和重开',async t=>{
  const session=new Session(emptyProject()),blank=session.accepted
  const {project:original,selectedId:id}=followup(session.current,charge)!
  assert.deepEqual(blank,emptyProject())
  session.propose(original)
  assert.equal(session.accepted,blank)
  const [s,b]=original.skills
  assert.equal(s.id,id)
  assert.deepEqual([s.action,s.pattern,s.charge,s.showRange,s.count,s.effect],['gather','field',true,true,1,'none'])
  assert.deepEqual(original.graph!.edges,[{from:id,to:b.id,when:'contact',wait:0,passive:true}])
  const before=preview(session.current)
  assert.deepEqual(before.casts[1].targets,[2])
  assert.equal(before.casts[1].start,s.release)
  assert.equal(before.sample(s.release-1/blank.fps).contacts.length,0)
  assert.equal(before.sample(s.release).statuses.length,0)
  const peak=s.release+launchOf(original).duration/2
  assert.equal(before.sample(peak).motion[1].pos.y,launchOf(original).height)
  session.accept()

  const count=before.casts[1].targets!.length
  const low=followup(session.current,'这个击飞太多了',id,count)!
  assert.equal(low.question,undefined)
  assert.equal(low.selectedId,id)
  const expected=structuredClone(original)
  launchOf(expected).height=.7
  assert.deepEqual(low.project,expected)
  session.propose(low.project)
  assert.equal(preview(session.current).sample(peak).motion[1].pos.y,.7)
  assert.equal(preview(session.accepted).sample(peak).motion[1].pos.y,1.1)
  session.accept()

  const fast=followup(session.current,'蓄力时间太长了',b.id,count)!
  assert.equal(fast.selectedId,id)
  assert.deepEqual(changes(s,fast.project.skills[0]),['release'])
  assert.equal(fast.project.skills[0].release,1.05)
  assert.deepEqual(fast.project.graph,low.project.graph)
  const next=preview(fast.project)
  assert.equal(next.casts[1].start,1.05)
  assert.deepEqual(next.casts[1].targets,[2])
  session.propose(fast.project)
  session.accept()
  session.undo()
  assert.deepEqual(session.current,low.project)
  session.redo()
  const saved=await reopen(session.accepted)
  assert.deepEqual(preview(saved).sample(1.2),next.sample(1.2))
  t.diagnostic(JSON.stringify({preview:[original,low.project,saved].map(p=>({
    release:p.skills[0].release,height:launchOf(p).height,area:p.skills[0].area,
    targets:preview(p).casts[1].targets,
  }))}))
})

test('换位后实际击飞两人先询问，明确回复只改高度或半径，落空不启动击飞',()=>{
  const {project:p,selectedId:id}=followup(emptyProject(),charge)!
  p.actors[1].pos=pt(-1,0)
  p.actors[2].pos=pt(1.6,0)
  const hit=preview(p).casts[1].targets!
  assert.deepEqual(hit,[2,3])
  const before=structuredClone(p)
  const ask=followup(p,'这个击飞太多了',id,hit.length)!
  assert.equal(ask.project,p)
  assert.match(ask.question!,/低一点.*范围/)
  assert.deepEqual(p,before)
  const low=followup(ask.project,'低一点',ask.selectedId,hit.length)!
  assert.deepEqual(low.project.skills,p.skills)
  assert.deepEqual(preview(low.project).casts[1].targets,hit)
  assert.ok(launchOf(low.project).height<launchOf(p).height)
  const narrow=followup(ask.project,'范围小一点',ask.selectedId,hit.length)!
  assert.deepEqual(changes(p.skills[0],narrow.project.skills[0]),['area'])
  assert.deepEqual(narrow.project.graph,p.graph)
  assert.deepEqual(preview(narrow.project).casts[1].targets,[2])
  p.actors[1].immune=true
  p.actors[2].pos=pt(8,0)
  const miss=preview(p)
  assert.equal(miss.casts.length,1)
  assert.ok(miss.sample(2).motion.every(m=>m.pos.y===0))
  const reply=followup(p,'这个击飞太多了',id,0)!
  assert.equal(reply.project,p)
  assert.match(reply.question!,/没有人/)
})

test('空白 → 转圈圈 → 想要速度更快 → 转圈时候剑更大点，保持原时窗和实际接触',async t=>{
  const session=new Session(emptyProject())
  const initial=followup(session.current,turn)!
  session.propose(initial.project)
  session.accept()
  const {selectedId:id}=initial,s=initial.project.skills[0]
  assert.deepEqual([s.action,s.pattern,s.prop,s.spin,s.duration,s.count,s.effect],['sweep','field','blade',1,2,1,'none'])
  const faster=followup(session.current,'想要速度更快',id)!
  const fast=faster.project.skills[0]
  assert.deepEqual(changes(s,fast),['spin'])
  assert.equal(fast.spin!*fast.duration,3)
  session.propose(faster.project)
  session.accept()
  const enlarged=followup(session.current,'转圈时候剑更大点',id)!
  const big=enlarged.project.skills[0]
  assert.deepEqual(changes(fast,big),['propScale'])
  assert.ok(big.propScale!>fast.propScale!)
  assert.deepEqual(enlarged.project,modify(faster.project,id,{propScale:big.propScale}))
  const a=preview(initial.project),b=preview(faster.project),c=preview(enlarged.project)
  assert.equal(a.span,b.span)
  assert.equal(b.span,c.span)
  for(let frame=0;frame<=Math.ceil(c.span*30);frame++){
    const t=frame/30
    assert.deepEqual(c.sample(t).contacts,b.sample(t).contacts)
    assert.deepEqual(b.sample(t).contacts,a.sample(t).contacts)
  }
  session.propose(enlarged.project)
  session.cancel()
  assert.deepEqual(session.current,faster.project)
  session.propose(enlarged.project)
  session.accept()
  session.undo()
  assert.deepEqual(session.current,faster.project)
  session.redo()
  await reopen(session.current)
  t.diagnostic(JSON.stringify({preview:[s,fast,big].map(({spin,propScale,duration,area})=>({spin,propScale,duration,area}))}))
})

test('机制同义表达、选区隔离、锁和不相关输入',()=>{
  const first=followup(emptyProject(),'我想做一个不停旋转的技能')!
  const second=followup(first.project,'来一招蓄势重击，圈出范围，震飞周围敌人')!
  const third=followup(second.project,'来一个转圈的技能')!
  const p=third.project
  const before=structuredClone(p)
  assert.equal(followup(p,'快一点',second.selectedId),undefined)
  assert.equal(followup(p,'想要移动速度更快',first.selectedId),undefined)
  assert.equal(followup(p,'剑放大一点',second.selectedId),undefined)
  assert.equal(followup(p,'射出三枚冰晶',third.selectedId),undefined)
  assert.equal(followup(emptyProject(),'给我一个金色法阵旋转的技能'),undefined)
  assert.equal(followup(p,'转得更快')!.project,p)
  const fast=followup(p,'加快转速',third.selectedId)!.project
  assert.deepEqual(fast.skills.slice(0,-1),p.skills.slice(0,-1))
  assert.deepEqual(changes(p.skills.at(-1)!,fast.skills.at(-1)!),['spin'])
  const low=followup(p,'飞得太高了',p.skills[2].id,1)!
  assert.deepEqual(low.project.skills,p.skills)
  assert.equal(low.selectedId,second.selectedId)
  assert.deepEqual(p,before)
  p.locks.push({id:first.selectedId,part:'action'},{id:p.skills[2].id,part:'casting'})
  assert.throws(()=>followup(p,'想要速度更快',first.selectedId),/锁定/)
  assert.throws(()=>followup(p,'低一点',second.selectedId),/锁定/)
})

test('从既有蓝图的等待和击飞节点向上定位，追问不跳到无关的首招',()=>{
  const spin=followup(emptyProject(),turn)!.project
  const p=choreograph(spin,'先蓄力脚下法阵，命中后等待半秒再击飞1.5米')!.project
  const [,field,delay,launch]=p.skills
  const ask=followup(p,'这个击飞太多了',undefined,2)!
  assert.equal(ask.project,p)
  assert.equal(ask.selectedId,field.id)
  assert.ok(ask.question)
  const next=followup(p,'范围小一点',delay.id,2)!
  assert.equal(next.selectedId,field.id)
  assert.deepEqual(changes(field,next.project.skills[1]),['area'])
  assert.deepEqual(p.graph,next.project.graph)
  const shorter=followup(next.project,'蓄力再快一点',launch.id)!
  assert.deepEqual(changes(next.project.skills[1],shorter.project.skills[1]),['release'])
  assert.deepEqual(shorter.project.skills[0],spin.skills[0])
  const b=p.graph!.behaviors![launch.id]
  if(b.kind!=='launch')throw Error('缺少击飞')
  b.height=.15
  const narrow=followup(p,'太多了',launch.id,2)!
  assert.deepEqual(changes(field,narrow.project.skills[1]),['area'])
  assert.deepEqual(narrow.project.graph,p.graph)
  p.locks.push({id:field.id,part:'impact'})
  assert.throws(()=>followup(p,'范围缩小一点',launch.id,2),/锁定/)
})
