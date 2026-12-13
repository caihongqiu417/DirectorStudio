import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {emptyStage,inkSequence,startInk} from './ink-host.js'
import {emptyInk,inkAnchors,inkFx,measureFxLoop,reviseFxStroke,compileFx,sampleFx,type FxPoint} from './index.js'
import {Session,modify,projectSchema} from '../../sdk/document.js'
import {createRuntime} from '../../sdk/runtime.js'
const p=(x:number,z:number)=>({x,y:0,z})
const circle=(x:number,z:number,r:number)=>Array.from({length:55},(_,i)=>p(x+r*Math.cos(i*Math.PI/27),z+r*Math.sin(i*Math.PI/27)))
test('off-center zone from the same preview changes targets, then only wait',async()=>{
  const engine=await createRuntime(await readFile('public/runtime.wasm'))
  const base=startInk(emptyStage(),false,true),session=new Session(base)
  let ink=emptyInk('pulse',base.actors[0].pos)
  for(const [radius,ids] of [[1.8,[2,3]],[.61,[2]],[.12,[]]] as const){
    const skill=session.current.skills[0],center=radius===.12?4:.8
    const a=reviseFxStroke({skill,ink,stroke:circle(center,0,radius),fps:30,frame:12,mode:'field',text:''})
    session.propose(modify(session.current,skill.id,a.patch));ink=a.ink
    const s=session.current.skills[0]
    assert.equal(s.area,radius)
    const f=sampleFx(compileFx(inkFx(s,ink,30)),12,inkAnchors(ink,base.actors[0].pos,s))
    for(const q of f.commands.find(c=>c.layerId==='range')!.points)
      assert.ok(Math.abs(Math.hypot(q.x-center,q.z)-radius)<1e-8)
    const seq=inkSequence(engine,session.current,ink)
    assert.deepEqual(seq.sample(1.8).motion.filter(m=>m.pos.y>0).map(m=>m.target),ids)
    const shorter=reviseFxStroke({skill:s,ink,stroke:[],text:'蓄力太久了',fps:30,frame:12,mode:'auto'})
    assert.deepEqual(shorter.patch,{release:1.05})
    assert.deepEqual(shorter.ink,ink)
    assert.equal(seq.sample(1.4).contacts.length,0)
  }
  session.cancel();assert.deepEqual(session.accepted,projectSchema.parse(base))
})
test('select visible sampled outline and redraw in object space without changing other tracks',()=>{
  const base=startInk(emptyStage(),true,false)
  const skill={...base.skills[0],spin:1.5,area:1.31}
  const ink=emptyInk(skill.id,base.actors[0].pos)
  const fps=30,frame=25,ctx={fps,frame,ink,skill,text:''}
  const anchors=inkAnchors(ink,base.actors[0].pos,skill)
  const prev=sampleFx(compileFx(inkFx(skill,ink,fps)),frame,anchors)
  const sampled=prev.commands.find(c=>c.layerId==='outline')!.points
  const q=sampled[2]
  const loop=circle(q.x,q.z,.28)
  assert.throws(()=>reviseFxStroke({...ctx,frame:0,mode:'select',stroke:loop,sampled}))
  assert.throws(()=>reviseFxStroke({...ctx,mode:'select',stroke:circle(3,0,.25),sampled}))
  const pick=reviseFxStroke({...ctx,mode:'select',stroke:loop,sampled})
  const stroke:FxPoint[]=[p(0,0),p(.7,-.1),p(1.5,0),p(.7,.1),p(0,0)]
  const next=reviseFxStroke({...ctx,mode:'auto',stroke,selectedId:pick.selectedId})
  assert.deepEqual(next.patch,{propScale:1.5})
  const after=sampleFx(compileFx(inkFx({...skill,...next.patch},next.ink,fps)),frame,anchors)
  assert.notDeepEqual(after.commands.find(c=>c.layerId==='outline')!.points,sampled)
  assert.deepEqual(after.commands.filter(c=>c.layerId!=='outline'),prev.commands.filter(c=>c.layerId!=='outline'))
  assert.throws(()=>measureFxLoop([p(0,0),p(1,2)]))
  assert.throws(()=>reviseFxStroke({...ctx,mode:'redraw',stroke,skill:{...skill,id:'other'}}))
})
