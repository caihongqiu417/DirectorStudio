import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {changes,createSkill,emptyProject,modify,projectSchema,pt,type Project} from '../sdk/document.js'
import {createStrike,fighterEdit} from '../sdk/fighter.js'
import {impactEdit} from '../sdk/impactEdit.js'
import {buildSequence} from '../sdk/kit.js'
import {bindSlot,projectSlots} from '../sdk/loadout.js'
import type {Skill} from '../sdk/model.js'
import {gestureTime,planSteps} from '../sdk/performance.js'
import {createRuntime} from '../sdk/runtime.js'

const runtime=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
const defaults={amplitude:1,weight:1,shade:'light'} as const
const expression=(step:'auto'|'stay'|'left'|'right',stride=1)=>({...defaults,step,stride})
const kinds=['basic','heavy','rising','empowered','sweep'] as const

function play(p:Project,distance=1.58){
  const actors=p.actors.slice(0,2).map((a,i)=>({...a,pos:pt(0,distance*i)}))
  const seq=buildSequence(runtime,p.skills,p.skills[0].id,actors,
    ()=>({origins:[{x:0,y:1,z:0}],aim:actors[1].pos}),p.graph?.edges,p.graph?.behaviors)
  assert.equal(seq.casts.length,p.skills.length)
  const step=planSteps(seq.casts,p.fps)
  const beats=seq.casts.map(c=>{
    const at=Math.ceil((c.start+c.skill.release)*p.fps-1e-8)/p.fps
    if(c.skill.melee)assert.ok(Math.abs(gestureTime(c,at,p.fps)-c.skill.release)<1e-7)
    const pose=step(at)
    return [pose?.left,pose?.right,pose?.stride??1]
  })
  return {step,beats,span:seq.span,hits:seq.sample(seq.span).contacts.filter(c=>c.target===actors[1].id),
    timing:seq.casts.map(({start,span,contacts})=>({start,span,contacts}))}
}
function chain(...skills:Skill[]):Project{
  return {...emptyProject(),skills:skills.map((s,i)=>i+1===skills.length?s:
    {...s,link:{when:'finish',passive:false,wait:0,next:skills[i+1].id}})}
}

test('五类挥击均可左右换手，步法独立，短步与大步保留完整起落相位',()=>{
  for(const kind of kinds)for(const hand of ['left','right'] as const){
    const s={...createStrike(kind),hand}
    const p=chain(s)
    const legacy=play(p)
    assert.deepEqual(play(modify(p,s.id,{expression:expression('auto')})).beats,legacy.beats)
    for(const side of ['left','right'] as const)for(const stride of [.4,1.1]){
      const q=modify(p,s.id,{expression:expression(side,stride)})
      const result=play(q)
      assert.deepEqual(result.beats,[[+(side==='left'),+(side==='right'),stride]])
      const frame=(i:number)=>result.step(i/q.fps)!
      const path=Array.from({length:Math.ceil(result.span*q.fps)+1},(_,i)=>frame(i))
      assert.ok(path.some(f=>f[side]>0&&f[side]<1))
      for(const [i,f] of path.entries()){
        assert.ok(f[side]>=0&&f[side]<=1)
        assert.equal(f[side==='left'?'right':'left'],0)
        if(f[side]>0)assert.equal(f.stride??1,stride)
        assert.deepEqual(frame(path.length-1-i),path.at(-1-i))
      }
    }
    // 明确选择原地时，不能让 undefined 触发动作层原有的默认迈步。
    const stay=play(modify(p,s.id,{expression:expression('stay')}))
    for(let i=0;i<=stay.span*p.fps;i++){
      const f=stay.step(i/p.fps)
      assert.ok(f&&f.left===0&&f.right===0)
    }
  }
})

test('接招换手及手动指定出脚后，自动步跟随上一次实际出脚，近远不改节奏和命中',()=>{
  const base=chain(...kinds.map((k,i)=>({...createStrike(k),hand:i===1?'left' as const:'right' as const})))
  const steps=[expression('auto'),expression('auto'),expression('left',.4),expression('auto'),expression('auto',1.1)]
  const edited=base.skills.reduce((p,s,i)=>modify(p,s.id,{expression:steps[i]}),base)
  for(const fps of [24,30,60] as const)for(const distance of [1.58,6]){
    const before=play({...base,fps},distance),after=play({...edited,fps},distance)
    assert.deepEqual(after.beats,[[0,1,1],[1,0,1],[1,0,.4],[0,1,1],[1,0,1.1]])
    assert.equal(before.hits.length,distance===6?0:kinds.length)
    assert.deepEqual(after.hits,before.hits)
    assert.deepEqual(after.timing,before.timing)
    assert.equal(after.span,before.span)
  }
})

test('原地不消耗交替次数，远程打断后重新按持手起步，单独指定步幅也有效',()=>{
  const left={...createStrike('basic'),expression:{...defaults,step:'left' as const}}
  const stay={...createStrike('heavy'),expression:expression('stay')}
  const auto={...createStrike('rising'),hand:'left' as const,expression:{...defaults,stride:.6}}
  assert.deepEqual(play(chain(left,stay,auto)).beats,[[1,0,1],[0,0,1],[0,1,.6]])
  const orb=createSkill('远程')
  assert.deepEqual(play(chain(left,orb,auto)).beats,[[1,0,1],[0,0,1],[1,0,.6]])
})

test('调范围能令命中变落空，指定步法仍跟随技能，换槽重排和插入远程后可重开',()=>{
  const s=createStrike('basic'),orb=createSkill('远程')
  let p=modify({...emptyProject(),skills:[s,orb]},s.id,{expression:expression('left',.7)})
  p=bindSlot(p,s.id,'basic')
  const slot=p.slots![0].id
  assert.equal(play(projectSlots(p,[slot])).hits.length,1)
  p=fighterEdit(p,'范围改成0.5米',s.id)!.project
  assert.equal(play(projectSlots(p,[slot])).hits.length,0)
  assert.deepEqual(p.skills[0].expression,expression('left',.7))
  p=bindSlot(p,s.id,'ultimate',undefined,slot)
  p=bindSlot(p,orb.id,'skill')
  const order=[slot,p.slots![1].id,slot]
  const copies=projectSlots(p,order)
  const q=projectSchema.parse(JSON.parse(JSON.stringify(copies)))
  assert.deepEqual(q,copies)
  const first=play(q)
  assert.deepEqual(first.beats,[[1,0,.7],[0,0,1],[1,0,.7]])
  const revised=modify(q,q.skills[2].id,{expression:expression('right',.9)})
  const next=play(revised)
  assert.deepEqual(next.beats,[[1,0,.7],[0,0,1],[0,1,.9]])
  assert.deepEqual(next.timing,first.timing)
  assert.deepEqual(q.skills[2].expression,p.skills[0].expression)
})

test('动作锁拦截改脚和步幅，独立改色仍保留步法，拒绝非法步幅和枚举',()=>{
  const s=createStrike('rising'),before=chain(s),style=expression('right',.8)
  const q=modify(before,s.id,{expression:style})
  assert.deepEqual(changes(s,q.skills[0]),['action'])
  q.locks.push({id:s.id,part:'action'})
  for(const next of [expression('left',.8),expression('right',.7),defaults])
    assert.throws(()=>modify(q,s.id,{expression:next}),/动作.*锁定/)
  const ink=impactEdit(q,'这招特效改成黑紫色',s.id)!.project
  assert.deepEqual(ink.skills[0].expression,{...style,shade:'ink'})
  for(const values of [{stride:.39},{stride:1.11},{step:'side'}])
    assert.equal(projectSchema.safeParse({...before,skills:[{...s,expression:{...style,...values}}]}).success,false)
})
