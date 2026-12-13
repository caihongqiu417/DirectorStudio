import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {requirements} from './index.js'
import {actorAt,buildSequence,createRuntime,createSkill,pt} from '../../sdk/index.js'

test('前方踏入光圈后减速，亮起回声；移到圈外时亮起另一色回声',async()=>{
  const engine=await createRuntime(await readFile(new URL('../../public/runtime.wasm',import.meta.url)))
  const skills=['圈','内','外'].map(id=>({...createSkill(id,id),pattern:'field' as const,
    count:1,release:.5,area:2,effect:'slow' as const,duration:1}))
  const edges=(['contact','miss'] as const).map((when,i)=>({from:'圈',to:skills[i+1].id,when,passive:true,wait:.1}))
  // Follow-up signals have no status of their own.
  const nodes=skills.map((s,i)=>i?{...s,effect:'none' as const}:s)
  for(const [z,branch,v] of [[1,'内',.5],[6,'外',1]] as const){
    const actors=[actorAt(1,'a',0,0,0),{...actorAt(2,'b',1,0,z),velocity:pt(1,0)}]
    const seq=buildSequence(engine,nodes,'圈',actors,()=>({aim:pt(0,4),origins:[pt(0,0)]}),edges)
    assert.deepEqual(seq.casts.map(c=>c.skill.id),['圈',branch])
    for(const [t,speed] of [[.49,1],[.75,v],[1.51,1]]){
      assert.equal(seq.sample(t).motion.find(m=>m.target===2)?.velocity.x,speed)
    }
  }
})
test('追踪键唯一，每条需求可回到官方页',async()=>{
  const matrix=JSON.parse(await readFile(new URL('./matrix.json',import.meta.url),'utf8'))
  const rows=[...requirements(matrix)]
  assert.equal(new Set(matrix.heroes.map((h:{id:number})=>h.id)).size,matrix.heroes.length)
  assert.equal(new Set(rows.map(r=>JSON.stringify([r.id,r.slot,r.tag]))).size,rows.length)
  assert.ok(rows.every(r=>r.url.startsWith('https://pvp.qq.com/') && ['有实测','仅可组合','缺能力','未知'].includes(r.status)))
})
