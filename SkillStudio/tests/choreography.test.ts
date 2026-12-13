import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {choreograph} from '../sdk/choreography.js'
import {createSkill,emptyProject,projectSchema,pt,type Project} from '../sdk/document.js'
import {buildSequence} from '../sdk/kit.js'
import {createRuntime} from '../sdk/runtime.js'

const runtime=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
const run=(p:Project)=>buildSequence(runtime,p.skills,p.skills[0].id,p.actors,(_s,_time,actors)=>({
  origins:[{...actors[0].pos,y:1}],aim:p.aim,
}),p.graph!.edges,p.graph!.behaviors)
const sample='先突进3米，然后手持月杖横扫一道金色近身光弧，命中后击飞1.5米，落空后加护盾'
const nodes=(p:Project)=>p.skills.map(s=>p.graph!.behaviors![s.id])
const edges=(p:Project)=>p.graph!.edges.map(e=>[p.skills.findIndex(s=>s.id===e.from),e.when,p.skills.findIndex(s=>s.id===e.to),e.wait])

test('从空白生成实际可运行的互斥分支，换位重播只走落空分支',()=>{
  const original=emptyProject()
  const {project:p,selectedId}=choreograph(original,sample)!
  assert.deepEqual(original,emptyProject())
  assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(p))),p)
  assert.equal(selectedId,p.skills[0].id)
  const [dash,skill,launch,shield]=nodes(p)
  assert.equal(dash.kind==='dash'&&dash.distance,3)
  assert.equal(skill,undefined)
  assert.equal(launch.kind==='launch'&&launch.height,1.5)
  assert.equal(shield.kind,'shield')
  const s=p.skills[1]
  assert.deepEqual([s.prop,s.action,s.pattern,s.count,s.color,s.effect],['staff','sweep','sweep',1,'#ffc25c','none'])
  assert.deepEqual(edges(p),[[0,'finish',1,0],[1,'contact',2,0],[1,'miss',3,0]])
  const hit=run(p)
  assert.deepEqual(hit.casts.map(c=>c.behavior?.kind),['dash',undefined,'launch'])
  const contact=dash.duration+s.release
  assert.equal(hit.casts[2].start,contact)
  assert.deepEqual(hit.casts[2].targets,[2])
  assert.equal(hit.sample(contact+launch.duration/2).motion[1].pos.y,1.5)
  const miss=run({...p,actors:p.actors.map((a,i)=>i?{...a,pos:pt(-6,i)}:a)})
  assert.deepEqual(miss.casts.map(c=>c.behavior?.kind),['dash',undefined,'shield'])
  assert.deepEqual(miss.casts[2].targets,[1])
  assert.equal(miss.casts[2].start,contact)
  assert.equal(miss.sample(contact+.2).motion[1].pos.y,0)
})

test('显式等待与连线等待分开，命中状态留在原技能，不产生额外弹道',()=>{
  const {project:p}=choreograph(emptyProject(),'先闪现三米，等半秒再横扫近身光弧，命中后冻结两秒，命中0.25秒后击退一点五米，生效后加护盾三秒')!
  const [blink,wait,,push,shield]=nodes(p)
  assert.equal(blink.kind==='blink'&&blink.distance,3)
  assert.deepEqual(wait,{kind:'delay',duration:.5})
  assert.equal(push.kind==='push'&&push.distance,1.5)
  assert.deepEqual(shield,{kind:'shield',duration:3})
  assert.deepEqual(edges(p),[[0,'finish',1,0],[1,'finish',2,0],[2,'contact',3,.25],[2,'active',4,0]])
  assert.deepEqual([p.skills[2].effect,p.skills[2].duration],['freeze',2])
  const seq=run(p)
  const contact=blink.duration+.5+p.skills[2].release
  assert.deepEqual(seq.casts.map(c=>c.behavior?.kind),['blink','delay',undefined,'shield','push'])
  assert.equal(seq.casts[3].start,contact)
  assert.equal(seq.casts[4].start,contact+.25)
  assert.deepEqual(seq.sample(contact+.1).statuses.map(m=>[m.target,m.effect]),[[2,'freeze']])
})

test('从旧作品续接命中、落空，保留既有后续和其他节点，行为可同帧并发',()=>{
  const a=createSkill('起手','a'),b=createSkill('收势','b')
  a.link={next:b.id,when:'finish',wait:.4,passive:false}
  const legacy={...emptyProject(),skills:[a,b]}
  const {project:p,selectedId}=choreograph(legacy,'命中后加护盾','a')!
  assert.equal(p.skills[2].id,selectedId)
  assert.equal(nodes(p)[2].kind,'shield')
  assert.deepEqual(edges(p),[[0,'finish',1,.4],[0,'contact',2,0]])
  assert.equal(legacy.skills[0].link?.next,'b')
  assert.equal(p.skills[0].link,undefined)
  p.graph!.positions.a={x:41,y:82}
  const q=choreograph(p,'第一段命中后同时击飞2米和击退3米，落空后回身4米',b.id)!.project
  assert.deepEqual(q.skills.slice(0,3),p.skills)
  assert.deepEqual(q.graph!.positions,p.graph!.positions)
  assert.deepEqual(edges(q).slice(-3),[[0,'contact',3,0],[0,'contact',4,0],[0,'miss',5,0]])
  assert.deepEqual(nodes(q).slice(-3).map(b=>b.kind),['launch','push','return'])
  assert.equal(q.graph!.edges.length,p.graph!.edges.length+3)
})

test('局部调参只修改被点名的行为，不重置时长、位置、选择之外的节点或其他锁',()=>{
  const p=choreograph(emptyProject(),'先等待半秒，然后突进3米持续0.75秒，接着抬手放出两颗冰蓝色灵珠，出手时开盾')!.project
  const [a,b,c,d]=p.skills
  assert.deepEqual([c.count,c.color], [2,'#70deff'])
  assert.deepEqual(edges(p).at(-1),[2,'release',3,0])
  p.locks.push({id:a.id,part:'casting'})
  p.graph!.positions[b.id]={x:321,y:123}
  const before=structuredClone(p)
  const {project:q,selectedId}=choreograph(p,'把第二段移远一点，其他不变',d.id)!
  assert.deepEqual(p,before)
  assert.equal(selectedId,b.id)
  const wanted=structuredClone(p)
  wanted.graph!.behaviors![b.id]={kind:'dash',distance:3.5,duration:.75,height:0}
  assert.deepEqual(q,wanted)
  const r=choreograph(q,'持续时间改成1.2秒',b.id)!.project
  assert.deepEqual(nodes(r)[1],{kind:'dash',distance:3.5,duration:1.2,height:0})
  assert.throws(()=>choreograph(p,'第1段改为3秒'),/锁定/)
  assert.throws(()=>choreograph(p,'然后回身',a.id),/锁定/)
  assert.equal(choreograph(p,'冻结两秒',b.id),undefined)
  assert.equal(choreograph(p,'第一段冷却半秒'),undefined)
})

test('命中分支自身也有弹道时，落空仍连接原技能；没有标点也能区分等待和位移',()=>{
  const p=choreograph(emptyProject(),'先冲刺再横扫近身光弧，若命中则释放一枚红色星环，否则等待500毫秒再加护盾，不造成伤害')!.project
  assert.deepEqual(edges(p),[[0,'finish',1,0],[1,'contact',2,0],[1,'miss',3,0],[3,'finish',4,0]])
  assert.equal(p.skills[2].shape,'ring')
  assert.deepEqual(nodes(p)[3],{kind:'delay',duration:.5})
  assert.equal(nodes(p)[4].kind,'shield')
  const q=choreograph(emptyProject(),'先突进三米再横扫近身光弧命中后冻结2秒并击飞2米落空开盾')!.project
  assert.deepEqual(edges(q),[[0,'finish',1,0],[1,'contact',2,0],[1,'miss',3,0]])
  assert.equal(q.skills[1].effect,'freeze')
})

test('常规技能留给其他解析器，未知分句不生成半套；超限和无来源的条件明确报错',()=>{
  const p=emptyProject()
  for(const text of ['','放出三只晶蝶，命中后冻结两秒','先突进，然后不明指令','不要击退','横扫一道光弧然后飞出金色灵珠'])
    assert.equal(choreograph(p,text),undefined,text)
  for(const text of ['突进25米','击飞7米','等待16秒','突进-2米'])assert.throws(()=>choreograph(p,text),/时间|距离|时长/)
  assert.throws(()=>choreograph(p,'命中后击飞'),/选择/)
  assert.throws(()=>choreograph(p,Array(17).fill('突进').join('然后')),/16/)
  assert.deepEqual(p,emptyProject())
})
