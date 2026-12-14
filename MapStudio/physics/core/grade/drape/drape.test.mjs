import test from 'node:test'
import assert from 'node:assert/strict'
import {norm,sub,dot,add,mul} from '../../../cloth/contact.mjs'
import {islands,cover,fitMesh,mount} from './envelope.mjs'
import {bind,enclose} from './fit.mjs'
import {slide,propose,digest} from './index.mjs'
import {review} from './approve.mjs'
import {loadStudy} from './load.mjs'
import {sample} from './sample.mjs'

const piece=()=>({kind:'cloth',id:'fabric',pins:[{index:0},{index:1,position:[0,2,2]}],
  vertices:[[0,2,1],[0,2,2],[0,1,1]],triangles:[[0,1,2]],radius:.005})
const rail={from:[0,2,0],to:[0,2,3]}
const actor=()=>({id:'person',joints:{a:[0,0,0],b:[1,0,0]}})
function scene(){
  const extras={id:'background',joints:{}}
  return {fps:24,frames:[{actors:[actor(),extras]},{actors:[extras,actor()]}],
    systems:{cloth:{items:[piece()],colliders:[{id:'c',actor:'person',jointA:'a',jointB:'b',radius:.1}]}}}
}
const rig={actor:'person',replace:['c'],capsules:[{radius:.1,endpoints:[[[0,0,0],[1,0,0]],[[0,0,1],[1,0,1]]]}]}
test('空场挂布换向、斜向和双端行程都使用米，拒绝越轨、重复或动态挂点',()=>{
  const item=piece()
  const a=slide(item,rail,.6)
  const b=slide(item,{from:rail.to,to:rail.from},-.6)
  assert.deepEqual(a.item,b.item)
  assert.deepEqual(a.range,[-1,1])
  assert.deepEqual(a.item.pins[1].position,a.item.vertices[1])
  assert.deepEqual(item,piece())
  for(const d of [-1.1,1.1,Infinity])assert.throws(()=>slide(item,rail,d))
  const bad=structuredClone(item)
  bad.pins[0].body='moving'
  assert.throws(()=>slide(bad,rail,0))
  bad.pins[0]={index:1}
  assert.throws(()=>slide(bad,rail,0))
  const p=([x,y,z])=>[.6*z,y,.8*z]
  const sheet=piece()
  sheet.vertices=sheet.vertices.map(p)
  delete sheet.pins[1].position
  assert(norm(sub(slide(sheet,{from:p(rail.from),to:p(rail.to)},.5).delta,[.3,0,.4]))<1e-12)
})
test('面顺序、反射与旋转不丢面，分块胶囊包住每个采样点',()=>{
  assert.deepEqual(islands(7,[[4,5,6],[0,1,2],[3,1,0]]),[[0,1,2,3],[4,5,6]])
  assert.throws(()=>islands(3,[[1,-1,0]]))
  assert.throws(()=>cover(()=>[[0,0,0],[1,0,0],[2,0,0]],1,[0,1,2]))
  for(const dir of [-1,1]){
    const points=[[-2,.1,0],[2,0,.1],[-2,-.1,0],[2,0,-.1]]
    const vertices=t=>points.map(([x,y,z])=>t?[z+2,y+1,x*dir]:[x*dir,y,z])
    const [cap]=fitMesh({vertices,triangles:[[0,1,2],[3,1,0]],meta:{frames:2}})
    for(const [t,[a,b]] of cap.endpoints.entries())for(const p of vertices(t)){
      const d=sub(b,a),u=Math.min(1,Math.max(0,dot(d,sub(p,a))/dot(d,d)))
      assert(norm(sub(p,add(a,mul(d,u))))<=cap.radius+1e-10)
    }
  }
})
test('演员换位后保留原骨架，拒绝旧校准与漏帧，异步预览独立取快照',async()=>{
  const source=scene(),stamp=await digest(source)
  const options={stamp,item:'fabric',support:rail,distance:.2,skin:{...structuredClone(rig),stamp}}
  const pending=propose(source,options)
  options.skin.actor='background'
  const {project:p}=await pending
  assert.deepEqual(source,scene())
  assert(p.frames[1].actors[1].joints['skin/person/0/a'])
  assert.deepEqual(p.frames[1].actors[0],source.frames[1].actors[0])
  await assert.rejects(propose(source,options))
  await assert.rejects(propose(source,{...options,skin:{...rig,stamp:'stale'}}))
  await assert.rejects(propose(p,options))
  assert.throws(()=>mount(source,'person',[{...rig.capsules[0],endpoints:[]}],rig.replace))
  assert.deepEqual(source,scene())
})
test('骨段两端允许伸出，漏顶点拒绝，原姿势不变',()=>{
  const src=scene(),j=src.frames[0].actors[0].joints
  const opts={actor:'person',start:'a',end:'b'}
  assert.throws(()=>enclose(src.frames,opts,t=>t?[]:[[0,1,0]]))
  const fit=enclose(src.frames,opts,()=>[[-.4,.1,0],[1.4,.1,0]])
  assert(fit.left<0&&fit.right>1)
  bind(src,'c',fit)
  assert.deepEqual(j.a,[0,0,0])
  assert.throws(()=>bind(src,'c',fit))
})
const root=process.env.DRAPE_HOME
const examples=[['study-QEs98q','audit-ph7w73p6','mesh-tbh2_alu'],['study-pK1w12','audit-ox12n9d0','mesh-ga38s8qm']]
for(const [study,folder,mesh] of examples)test(study+' 原作、移动、全身校准、撤销重做和逐帧证据',{skip:!root},async()=>{
  const {session,source,bundle,file,checks}=await loadStudy(root,study,folder)
  const fresh=await sample(root,mesh,file.slice('grade/'.length))
  assert.deepEqual(fresh.request,bundle.request)
  assert.deepEqual(fitMesh(fresh.grab),bundle.version.options.skin.capsules)
  assert(checks.moved.flags>0&&checks.skin.flags===0)
  const first=session.preview()
  session.discard(first.id)
  const change=session.preview()
  await assert.rejects(session.confirm(source,{...first,confirm:true}))
  await assert.rejects(session.confirm(source,change))
  await assert.rejects(session.confirm({...source,fps:30},{...change,confirm:true}))
  assert.deepEqual(session.project,source)
  const edited=await session.confirm(source,{...change,confirm:true})
  assert.equal(await digest(edited),bundle.version.token)
  const apply=()=>session.confirm(session.project,{...session.preview(),confirm:true})
  assert.deepEqual(await apply(),source)
  assert.deepEqual(await apply(),edited)
  for(const alter of [b=>b.evidence.rows[1].flags++,b=>b.evidence.rows.pop(),b=>b.evidence.binary='old',
                      b=>b.version.pinError=.001,b=>b.version.limited=1,b=>b.version.options.distance=0]){
    const bad=structuredClone(bundle)
    alter(bad)
    await assert.rejects(review(source,bad))
  }
})
