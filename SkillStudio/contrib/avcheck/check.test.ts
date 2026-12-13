import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRuntime } from '../../sdk/runtime.js'
import { modify, Session } from '../../sdk/document.js'
import { inspectTake, inspectEdit, compareTakes, differences, timingBudget } from './index.js'
import { newScene, renderFixture } from './fixture.js'
import { applyAnswer, conversations, evaluateLanguage } from './corpus.js'
import { faults, extraControls } from './controls.js'

const runtime = await createRuntime(await readFile(new URL('../../public/runtime.wasm',import.meta.url)))
const base = newScene()
const regular = renderFixture(runtime,base)
test('first contact matches the authored time at all supported rates and after swapping actors',()=>{
  for (const fps of [24,30,60] as const) for (const swap of [false,true]) {
    const scene = structuredClone(base)
    scene.project.fps=fps
    if(swap) [scene.project.actors[0].pos,scene.project.actors[1].pos]=[scene.project.actors[1].pos,scene.project.actors[0].pos]
    const { take,expected,contacts } = renderFixture(runtime,scene)
    assert.deepEqual(contacts,[scene.project.skills[0].release])
    assert.deepEqual(inspectTake(take,expected).filter(c=>!c.pass),[])
  }
})
test('miss, muted cue and hidden flash are independent',()=>{
  for (const mode of ['miss','mute','hidden']) {
    const scene = structuredClone(base)
    if(mode==='miss')scene.project.actors[1].pos.x=8
    else scene.project=modify(scene.project,'echo',mode==='mute'?{sound:'off'}:{impact:false})
    const {take,expected}=renderFixture(runtime,scene)
    assert.equal(expected.audioCues.length, mode==='hidden'?1:0)
    assert.equal(expected.visualCues.length, mode==='mute'?1:0)
    assert.deepEqual(inspectTake(take,expected).filter(c=>!c.pass),[])
    if(mode==='miss'){
      const bad={...take,foreground:regular.take.foreground}
      assert.equal(inspectTake(bad,expected).find(c=>c.id==='audio-onset')?.pass,false)
    }
  }
})
test('each injected fault trips its intended probe',async()=>{
  for(const {name,detector,checks} of [...faults(regular.take,regular.expected),...await extraControls(regular.take)]) {
    assert.equal(checks.find(c=>c.id===detector)?.pass,false,name)
  }
})
test('probes distinguish masking by frequency from level alone',()=>{
  const t=structuredClone(regular.take)
  for (let i=1;i<t.mix.length-1;i++) {t.backing[i]=0.4*Math.sin(2*Math.PI*180*i/t.rate); t.mix[i]=t.backing[i]+t.foreground[i]}
  assert.equal(inspectTake(t,regular.expected).find(c=>c.id==='cue-band-margin')?.pass,true)
})
test('ordered two-turn answer keys preserve siblings, scope, and audible backing',()=>{
  for(const dialog of conversations()){
    let state=dialog.base
    for(const turn of dialog.turns) {
      const next=applyAnswer(state,turn.answer)
      assert.ok(inspectEdit(state,next,structuredClone(next)).every(r=>r.pass))
      const spoiled=structuredClone(next)
      spoiled.project.skills[1].volume=0
      assert.equal(inspectEdit(state,next,spoiled).find(r=>r.id==='preserved-values')?.pass,false)
      if(differences(state,next).length) assert.equal(inspectEdit(state,next,state)[0].pass,false)
      const after=renderFixture(runtime,next), before=renderFixture(runtime,state)
      const checks=compareTakes(after.take,before.take).detail as {lanes:string[]}
      assert.equal(checks.lanes.includes('backing'),turn.needsMusic)
      assert.equal(checks.lanes.includes('foreground'),next.project.skills[0].sound!==state.project.skills[0].sound)
      state=next
    }
  }
})
test('semantic adapter cannot mutate the oracle; exclusions remain visible',async()=>{
  const rows=await evaluateLanguage(conversations(375,4),(text,state)=>{state.project.skills[1].volume=0;return state},false)
  assert.equal(rows.filter(r=>r.status==='fail').length,6)
  assert.equal(rows.filter(r=>r.status==='untested').length,2)
  assert.deepEqual(conversations(10),conversations(10))
  assert.notDeepEqual(conversations(10),conversations(11))
})
test('player briefs change one axis at a time, repeat by seed and cover several uses',async()=>{
  const {playerBriefs}=await import('./players.js')
  const cases=playerBriefs(18473)
  assert.deepEqual(cases,playerBriefs(18473))
  assert.deepEqual([...new Set(cases.map(p=>p.axis))].sort(),['情绪','用途','风格'].sort())
  assert.ok(new Set(cases.flatMap(c=>[c.a.use,c.b.use])).size>=5)
  for(const c of cases)assert.equal(differences(c.a,c.b).length,1)
  assert.equal(cases[0].a.style,'爵士')
  assert.equal(cases[0].b.style,'蓝调')
})
test('preview cancellation, reopened rendering and invalid timing input',()=>{
  const editor=new Session(base.project)
  editor.propose(modify(editor.current,'echo',{volume:0}))
  assert.equal(editor.accepted.skills[0].volume,0.55)
  editor.cancel()
  assert.deepEqual(editor.current,base.project)
  const snapshot=structuredClone(base)
  const second=renderFixture(runtime,base).take
  assert.ok(compareTakes(regular.take,second).pass)
  assert.deepEqual(base,snapshot)
  assert.throws(()=>timingBudget([],10))
})
