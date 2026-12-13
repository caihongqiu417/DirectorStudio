import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {importSketch} from '../sdk/legacySketch.js'
import {projectSchema,pt,type Project} from '../sdk/document.js'
import {createRuntime} from '../sdk/runtime.js'
import {buildSequence} from '../sdk/kit.js'
import {followup} from '../sdk/followup.js'
import {readPack,exportPack} from '../sdk/pack.js'

const frameSource=await readFile(new URL('../contrib/gesture/frame12.ink.json',import.meta.url),'utf8')
const workSource=await readFile(new URL('../contrib/scenarios/three-lines.gesture.json',import.meta.url),'utf8')
const wasm=await readFile(new URL('../public/runtime.wasm',import.meta.url))
const runtime=await createRuntime(wasm)

async function roundTrip(p:Project){
  const file=projectSchema.parse(JSON.parse(JSON.stringify(p)))
  const restored=await readPack(await exportPack(file,wasm),wasm)
  assert.deepEqual(file,p)
  assert.deepEqual(restored.project,p)
}

test('第 12 帧旧稿还原屏幕圈选、重画、节点绑定与轴向倍率，可原样提取来源',async()=>{
  const packet=JSON.parse(frameSource)
  const {project:p,notice}=importSketch(frameSource)!
  const base=packet.work.project as Project
  assert.equal(p.sketchSource,frameSource)
  assert.equal(p.fps,30)
  assert.deepEqual(p.actors,base.actors)
  assert.deepEqual(p.graph,base.graph)
  assert.deepEqual(p.locks,base.locks)
  const id=packet.selection.nodeId
  const prop=p.skills.find(s=>s.id===id)!
  const original=base.skills.find(s=>s.id===id)!
  assert.deepEqual(prop,{...original,spin:3.5/(2*Math.PI),propScale:1.37})
  const ink=p.ink!.find(i=>i.skillId===id)!
  assert.equal(ink.part,'prop')
  assert.equal(ink.time,12/30)
  assert.deepEqual(ink.strokes.map(s=>s.points.length),[5,12])
  const [w,h]=packet.camera.cssExtent
  for(const [i,points] of [packet.strokes.lassoCss,packet.strokes.outlineCss].entries()){
    assert.deepEqual(ink.strokes[i].points,points.map(([x,y]:number[])=>({x:x/w,y:y/h})))
  }
  assert.match(notice,/12 帧/)
  assert.match(notice,/未还原手绘外形/)
  await roundTrip(p)
})

test('三线工程按绝对 XZ 轮廓恢复真实地圈，原技能时序、旋转和其他节点逐项不变',async()=>{
  const work=JSON.parse(workSource)
  const before=structuredClone(work)
  const {project:p,notice}=importSketch(work)!
  assert.deepEqual(work,before)
  assert.deepEqual(JSON.parse(p.sketchSource!),before)
  const [field,launch,spin]=p.skills
  assert.deepEqual(field,{...work.project.skills[0],showRange:true,zone:pt(.25,0),area:.66})
  assert.deepEqual([launch,spin],work.project.skills.slice(1))
  assert.deepEqual([spin.spin,spin.propScale,spin.area],[1.5,1,2.8])
  assert.deepEqual(p.ink!.map(i=>[i.skillId,i.part,i.time,i.strokes[0].points.length]),
    [[field.id,'area',0,40],[spin.id,'prop',0,15]])
  assert.match(notice,/俯视/)
  assert.match(notice,/圆形/)
  const sequence=buildSequence(runtime,p.skills,field.id,p.actors,(_s,_at,actors)=>({
    aim:p.aim,origins:[{...actors[0].pos,y:1.02}]
  }),p.graph!.edges,p.graph!.behaviors)
  assert.deepEqual(sequence.casts[1].targets,[2])
  assert.equal(sequence.casts[1].start,.78)
  assert.ok(sequence.sample(1).motion[1].pos.y>0)
  assert.equal(sequence.sample(1).motion[2].pos.y,0)
  const edited=followup(p,'想要速度更快',spin.id)!.project
  assert.equal(edited.skills[2].spin,2)
  assert.deepEqual(p.ink,edited.ink)
  assert.deepEqual(p.graph,edited.graph)
  assert.equal(edited.sketchSource,p.sketchSource)
  await roundTrip(edited)
})

test('变更原稿帧号和视口比例仍按输入计算，已有转速优先，锁住的道具不调整',()=>{
  const data=JSON.parse(frameSource)
  data.frame=18
  data.camera.cssExtent=data.camera.cssExtent.map((n:number)=>n*2)
  for(const points of [data.strokes.lassoCss,data.strokes.outlineCss])
    for(const pair of points){pair[0]*=2;pair[1]*=2}
  const s=data.work.project.skills[2]
  s.spin=2.2
  s.propScale=1.5
  const changed=importSketch(data)!.project
  assert.equal(changed.ink!.find(i=>i.skillId===s.id)!.time,.6)
  assert.equal(changed.skills[2].spin,2.2)
  assert.ok(changed.skills[2].propScale!>2)
  data.work.project.locks.push({id:s.id,part:'action'})
  const locked=importSketch(data)!
  assert.equal(locked.project.skills[2].propScale,1.5)
  assert.match(locked.notice,/锁定/)
})

test('未识别格式交回宿主，断开绑定、错误帧率和过大档案不生成半份工程',()=>{
  for(const unknown of [null,undefined,{},'not json',JSON.parse(workSource).project])
    assert.equal(importSketch(unknown),undefined)
  const data=JSON.parse(frameSource)
  data.selection.actorId=991
  assert.throws(()=>importSketch(data),/演员/)
  data.fps=24
  assert.throws(()=>importSketch(data),/帧率/)
  const work=JSON.parse(workSource)
  work.contours.layers[1].id='missing'
  assert.throws(()=>importSketch(work),/对应的技能/)
  assert.throws(()=>importSketch({...work,note:'x'.repeat(500001)}),/50 万/)
  assert.throws(()=>importSketch({format:'gesture/frame-ink@1'}),/资料不完整/)
})

test('高密度旧稿保留完整原文，工作台笔迹有界且优先保留已手调的范围',()=>{
  const work=JSON.parse(workSource)
  const field=work.project.skills[0]
  field.zone=pt(-1,2)
  field.area=3.35
  work.contours.layers[0].outline=Array.from({length:256},(_,i)=>[
    Math.cos(i*Math.PI/128),Math.sin(i*Math.PI/128)])
  const original='\uFEFF'+JSON.stringify(work,null,2)+'\r\n'
  const {project:p,notice}=importSketch(original)!
  assert.equal(p.sketchSource,original)
  assert.deepEqual(p.skills[0].zone,pt(-1,2))
  assert.equal(p.skills[0].area,3.35)
  assert.equal(p.ink![0].strokes[0].points.length,128)
  assert.match(notice,/128 点/)
})
