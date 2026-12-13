import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {emptyProject,modify,pt} from '../../sdk/document.js'
import {buildSequence} from '../../sdk/kit.js'
import {createRuntime} from '../../sdk/runtime.js'
import {plan,type FrameInk,type PlanInput} from './index.js'

const p=emptyProject(),center={x:0,y:0}
p.actors[0].pos=pt(0,0)
const circle=Array.from({length:49},(_,i)=>({x:2*Math.cos(i*Math.PI/24),y:2*Math.sin(i*Math.PI/24)}))
const drawing:FrameInk={frame:0,revision:7,activeId:null,selectedIds:[],center,blades:[],strokes:[{pixels:circle,ground:circle}]}
const input:PlanInput={project:p,activeId:null,selectedIds:[],revision:7,time:0,text:'蓄力时点亮范围，蓄完击飞圈内的人',drawing}
const candidate=await plan(input)
assert.deepEqual(candidate.unresolved,[])
assert.equal(candidate.project.skills[0].area,2)
const runtime=await createRuntime(await readFile(new URL('../../public/runtime.wasm',import.meta.url)))
const scene=structuredClone(candidate.project)
scene.actors[1].pos=pt(2.39,0);scene.actors[2].pos=pt(2.41,0)
const build=()=>buildSequence(runtime,scene.skills,scene.skills[0].id,scene.actors,()=>({aim:p.aim,origins:[scene.actors[0].pos]}),scene.graph!.edges,scene.graph!.behaviors)
assert.deepEqual(build().casts[1].targets,[2])
scene.actors[1].pos=pt(2.41,0)
assert.equal(build().casts.length,1)
for(const ink of [{...drawing,revision:6},{...drawing,frame:1},{...drawing,activeId:'old'},{...drawing,selectedIds:['old']},{...drawing,strokes:[{pixels:circle,ground:circle.map(q=>({...q,x:q.x+2}))}]}]){
  const refused=await plan({...input,drawing:ink})
  assert.ok(refused.unresolved.length);assert.deepEqual(refused.project,p)
}
const id=candidate.selectedId!
const locked={...candidate.project,locks:[{id,part:'impact' as const}]}
const focus={...drawing,activeId:id,selectedIds:[id]}
const smaller=circle.map(q=>({x:q.x*.5,y:q.y*.5}))
const result=await plan({...input,project:locked,activeId:id,selectedIds:[id],text:'',drawing:{...focus,strokes:[{pixels:smaller,ground:smaller}]}})
assert.deepEqual(result.project,locked);assert.ok(result.unresolved.length)
const red=await plan({...input,project:candidate.project,activeId:id,selectedIds:[id],text:'换成红色',drawing:{...focus,strokes:[]}})
assert.deepEqual(red.project,modify(candidate.project,id,{color:'#ff404b'}))

const spin=await plan({...input,text:'我想这么转'})
const sword=spin.selectedId!,time=.5
const lasso=[{x:20,y:10},{x:90,y:10},{x:90,y:60},{x:20,y:60},{x:20,y:10}]
const outline=[{x:0,y:30},{x:70,y:24},{x:145,y:30},{x:60,y:36},{x:0,y:30}]
const pick:FrameInk={...drawing,activeId:sword,selectedIds:[sword],frame:15,strokes:[{pixels:lasso},{pixels:outline}],
  blades:[{nodeId:sword,actorId:1,phase:'spin',castStart:0,grip:{x:0,y:30},tip:{x:100,y:30},scale:1}]}
const edit={...input,project:spin.project,activeId:sword,selectedIds:[sword],text:'',time,drawing:pick}
assert.deepEqual((await plan(edit)).project,modify(spin.project,sword,{propScale:1.45}))
for(const failed of [{...edit,time:0,drawing:{...pick,frame:0}},{...edit,drawing:{...pick,blades:[]}},
  {...edit,drawing:{...pick,actors:[{id:2,pixel:{x:55,y:30}}]}},{...edit,drawing:{...pick,blades:[{...pick.blades[0],nodeId:'other'}]}}]){
  const answer=await plan(failed)
  assert.ok(answer.unresolved.length)
  assert.deepEqual(answer.project,spin.project)
}
console.log('通过：范围边界、落空、失效帧和选区、锁定、轮廓缩放、阶段和对象歧义。')
