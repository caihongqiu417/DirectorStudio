import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Session,modify,projectSchema} from '../../sdk/document.js'
import {createRuntime} from '../../sdk/runtime.js'
import {auditionTake,render,voiceSchema,pcmWav,rate} from './index.js'
import {editFixture} from './fixture.js'
import {assess} from './assess.js'
import {grade,prompts,type Brief} from './grade.js'
const runtime=await createRuntime(await readFile(new URL('../../public/runtime.wasm',import.meta.url)))
const book=JSON.parse(await readFile(new URL('listening.json',import.meta.url),'utf8'))
const base=voiceSchema.parse(book.voice), trials:Brief[]=book.trials
const {hit,miss}=editFixture(), take=auditionTake(hit,runtime)

test('候选取消、采用、重开，技能和演员编号保留',()=>{
  const s=new Session(hit)
  s.propose(modify(s.current,'phrase',{sound:'wind'}))
  s.cancel()
  assert.deepEqual(s.accepted,hit)
  s.propose(modify(s.current,'phrase',{sound:'pulse'}))
  s.accept()
  assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(s.accepted))),s.accepted)
})
test('作品帧跟随 fps 和站位，接到、没接到、免疫、静音',()=>{
  for (const fps of [24,30,60] as const) {
    const a=auditionTake({...hit,fps},runtime)
    assert.equal(a.releases.length,6)
    assert.equal(new Set(a.hits.map(h=>h.shot)).size,6)
    for (const h of a.hits) assert.ok(Math.abs(h.at*fps-Math.round(h.at*fps))<1e-8)
  }
  for (const p of [miss,{...hit,actors:hit.actors.map((a,i)=>({...a,immune:i!==0}))}]) {
    const t=auditionTake(p,runtime)
    assert.equal(t.hits.length,0)
    assert.ok(t.releases.length>0)
    assert.ok(render(t,base).contact.every(x=>x===0))
  }
  assert.equal(render(auditionTake(modify(hit,'phrase',{sound:'off'}),runtime),base).peak,0)
})
test('七项指定修改通过，七项原声、改错层、反向、非法项拒绝',()=>{
  for (const t of trials) {
    const v={...base,...t.patch}
    assert.ok(assess(t.goal,take,base,v).pass,t.id)
    assert.ok(!assess(t.goal,take,base,base).pass,t.id)
    assert.ok(!assess(t.goal,take,base,{...v,bedLevel:0}).pass,t.id)
  }
  assert.ok(!assess('weight',take,base,{...base,...trials[1].patch}).pass)
  assert.ok(!voiceSchema.safeParse({...base,duckDb:3}).success)
  assert.throws(()=>pcmWav(Float32Array.of(1.01)))
})
test('留白与让位叠加时，第一发出手振幅保留；落空时让位无触发',()=>{
  const duck={...base,duckDb:-12}
  assert.deepEqual(render(take,duck).cast,render(take,{...duck,gapMs:160}).cast)
  const m=auditionTake(miss,runtime)
  assert.deepEqual(render(m,duck).mix,render(m,base).mix)
})
test('相同输入重放逐样本一致，写出 48 kHz 单声道 PCM',()=>{
  const a=pcmWav(render(take,base).mix),b=pcmWav(render(take,base).mix)
  assert.deepEqual(a,b)
  assert.equal(a.readUInt32LE(24),rate)
  assert.equal(a.readUInt16LE(22),1)
  assert.equal(a.readUInt32LE(40),a.length-44)
})
test('语言评测允许等效参数，漏答、超范围、无关修改、多余题单列',()=>{
  const answers=Object.fromEntries(prompts(trials).map((q,i)=>[q.id,trials[Math.floor(i/2)].patch]))
  answers.q01={registerHz:184,attackMs:56}
  assert.equal(grade(trials,take,base,answers).passed,14)
  delete answers.q01
  const result=grade(trials,take,base,{...answers,q03:{attackMs:-1},q04:{...answers.q04,bedLevel:0},x:{}})
  assert.equal(result.passed,11)
  assert.deepEqual(result.unknownIds,['x'])
})
