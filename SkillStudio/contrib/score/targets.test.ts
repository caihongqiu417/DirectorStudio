import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRuntime} from '../../sdk/runtime.js'
import {actorAt,createSkill,pt} from '../../sdk/document.js'
import {buildSequence} from '../../sdk/kit.js'
import {sampleMovement} from '../../sdk/movement.js'
import {containsPoint} from '../brush/contours.js'
import {inOutline} from './world.js'
import {mapTargets,releaseSnapshot} from './targets.js'
import {compileScore,type Score} from './index.js'

const engine=await createRuntime(readFileSync(new URL('../../public/runtime.wasm',import.meta.url)))
const base:Score=JSON.parse(readFileSync(new URL('sample/charge.score.json',import.meta.url),'utf8'))
const actors=[
  actorAt(18,'astral',0,0,0),
  {...actorAt(3,'ember',1,1,0),velocity:pt(3,0)},
  {...actorAt(91,'ember',1,4,0),velocity:pt(-2,0)},
  actorAt(4,'ember',0,-2,0),
  {...actorAt(66,'ember',1,1,0),immune:true},
  actorAt(42,'ember',1,2.5,0),actorAt(43,'ember',1,2.6,0),actorAt(44,'ember',1,3.01,0)]
const move={kind:'launch',distance:0,duration:.4,height:.35} as const
for(const f of [24,15])test('同一组演员对照 Score / kit / movement 第 '+f+' 帧',()=>{
  const release=f/30,snapshot=releaseSnapshot(actors,release)
  const skill={...createSkill('亮圈','a'),pattern:'field' as const,target:'self' as const,count:1,release,area:2.5,effect:'none' as const}
  const sequence=buildSequence(engine,[skill,createSkill('抬起','b')],'a',snapshot,
    ()=>({origins:[pt(0,0)],aim:pt(0,0)}),[{from:'a',to:'b',when:'contact',wait:0,passive:true}],{b:move})
  const raw=sequence.casts[0].contacts.map(c=>c.target).sort((a,b)=>a-b)
  const kit=sequence.casts[1]?.targets?.slice().sort((a,b)=>a-b)
  const entry=f===24?91:3
  assert.deepEqual(raw,[entry,42,43,66].sort((a,b)=>a-b))
  assert.deepEqual(kit,[entry,42,43].sort((a,b)=>a-b))
  const all=sampleMovement(move,snapshot,pt(0,0),release,release+.2,actors.map(a=>a.id)).map(a=>a.id)
  assert.deepEqual(all,[3,91,42,43,44])
  for(const include of ['others','opponents'] as const){
    const g=structuredClone(base)
    for(const n of g.nodes){
      if(n.op==='zone')n.include=include
      if(n.op==='cue'&&['preview','body'].includes(n.id))n.frames=f
    }
    const t=compileScore(g,{actors})
    assert.ok(t.ok)
    const selected=mapTargets(actors,t.events,'rise',f,include)
    assert.deepEqual(selected.targets,include==='others'?[entry,4,42]:[entry,42])
    assert.deepEqual(selected.friendlyCues,include==='others'?[4]:[])
    const ids=sampleMovement(move,snapshot,pt(0,0),release,release+.2,selected.movementTargets).map(a=>a.id)
    assert.deepEqual(ids,[entry,42])
    assert.deepEqual(selected.targets,t.events.filter(e=>e.node==='rise').map(e=>e.target))
    console.log({f,include,raw,kit,all,...selected})
  }
})
test('凹轮廓、边界、反向笔迹与笔刷线一致',()=>{
  const loop:[number,number][]=[[-1,-1],[1,-1],[1,0],[0,0],[0,1],[-1,1]]
  for(const points of [loop,[...loop].reverse()]){
    for(let x=-20;x<=20;x++)for(let z=-20;z<=20;z++)
      assert.equal(inOutline(points,x/10,z/10),containsPoint(points,[x/10,z/10]))
    const g=structuredClone(base)
    const zone=g.nodes.find(n=>n.op==='zone')!
    if(zone.op!=='zone')throw Error()
    delete zone.radius;zone.outline=points
    const t=compileScore(g,{actors:[actors[0],actorAt(4,'ember',0,-1,0),actorAt(91,'ember',1,.5,.5)]})
    assert.ok(t.ok)
    assert.deepEqual(t.events.filter(e=>e.node==='rise').map(e=>e.target),[4])
  }
})
