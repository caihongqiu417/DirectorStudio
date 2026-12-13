import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {bindSlot,composeSlots,projectSlots,unbindSlot} from '../sdk/loadout.js'
import {createSkill,emptyProject,modify,projectSchema,pt,type Project} from '../sdk/document.js'
import {createStrike,fighterEdit} from '../sdk/fighter.js'
import {graphOf,removeNode} from '../sdk/board.js'
import {buildSequence} from '../sdk/kit.js'
import {createRuntime} from '../sdk/runtime.js'
import {exportPack,readPack} from '../sdk/pack.js'

const wasm=await readFile(new URL('../public/runtime.wasm',import.meta.url))
const runtime=await createRuntime(wasm)
const run=(p:Project,index:number)=>buildSequence(runtime,p.skills,p.skills[index].id,p.actors,(_s,_t,actors)=>({
  origins:[{...actors[0].pos,y:1}],aim:p.aim,
}),p.graph?.edges,p.graph?.behaviors)
function project():Project{
  const p=emptyProject(['astral','ranger','ember'])
  p.actors[1].pos=pt(p.actors[0].pos.x+1.4,0)
  p.skills=[createStrike('basic'),{...createSkill('星雨'),pattern:'flight',count:1,effect:'none'}]
  return p
}
function compose(p:Project,...indices:number[]){
  const before=structuredClone(p),offset=p.skills.length
  const q=composeSlots(p,indices.map(i=>p.slots![i].id))
  assert.deepEqual(p,before)
  assert.equal(q.previewEntry,q.skills[offset].id)
  assert.deepEqual(q.skills.slice(0,offset),p.skills)
  assert.deepEqual(q.slots,p.slots)
  assert.deepEqual(q.actors,p.actors)
  assert.deepEqual(q.graph!.edges.slice(0,graphOf(p).edges.length),graphOf(p).edges)
  assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(q))),q)
  return q
}
const edges=(p:Project)=>p.graph!.edges.map(({from,to,when,passive,wait})=>[
  p.skills.findIndex(s=>s.id===from),p.skills.findIndex(s=>s.id===to),when,passive,wait,
])

test('旧工程允许没有默认入口，拒绝无效、悬空或误填的槽位编号',()=>{
  const original=project(),p=bindSlot(original,original.skills[0].id,'skill')
  assert.deepEqual(projectSchema.parse(original),original)
  assert.equal(Object.hasOwn(projectSchema.parse(p),'previewEntry'),false)
  for(const previewEntry of ['',null,42,'missing',p.slots![0].id]){
    const result=projectSchema.safeParse({...p,previewEntry})
    assert.ok(!result.success)
    assert.deepEqual(result.error.issues[0].path,['previewEntry'])
  }
  assert.equal(projectSchema.safeParse({...emptyProject(),previewEntry:'missing'}).success,false)
})

test('组合默认从最新副本开始，段落重排、解绑和封包重开后仍引用同一动作',async()=>{
  const p=project(),[a,b]=p.skills
  const bound=bindSlot(bindSlot(p,a.id,'basic'),b.id,'skill')
  const first=compose(bound,0,1)
  const second=compose(first,1,0)
  assert.notEqual(first.previewEntry,second.previewEntry)
  assert.equal(first.previewEntry,first.skills[2].id)
  const ids=second.skills.slice(4).map(s=>s.id)
  const unbound=unbindSlot(second,second.slots![1].id)
  const reordered={...unbound,skills:[...unbound.skills].reverse()}
  const reopened=(await readPack(await exportPack(reordered,wasm),wasm)).project
  assert.equal(reopened.previewEntry,ids[0])
  const at=reopened.skills.findIndex(s=>s.id===reopened.previewEntry)
  assert.deepEqual(run(reopened,at).casts.map(c=>c.skill.id),ids)
  const standalone=projectSlots(reopened,[reopened.slots![0].id])
  assert.equal(standalone.previewEntry,standalone.skills[0].id)
  assert.ok(!reopened.skills.some(s=>s.id===standalone.previewEntry))
})

test('只在删除入口动作时清除默认试放引用，保留其他动作和原工程',()=>{
  const p=project(),[start,next]=p.skills
  const q=bindSlot({...p,previewEntry:start.id},start.id,'basic')
  const afterOther=removeNode(q,next.id)
  assert.equal(afterOther.previewEntry,start.id)
  const cleared=removeNode(q,start.id)
  assert.equal(Object.hasOwn(cleared,'previewEntry'),false)
  assert.deepEqual(cleared.slots,[])
  assert.deepEqual(cleared.skills,[next])
  assert.equal(q.previewEntry,start.id)
  assert.equal(q.slots!.length,1)
  const blank=removeNode(afterOther,start.id)
  assert.equal(blank.skills.length,0)
  assert.equal(Object.hasOwn(blank,'previewEntry'),false)
})

test('同一节点可绑定任意类别及多个同类位置，换角色、换技能都保持槽位编号',()=>{
  const p=project(),[close,far]=p.skills
  let q=bindSlot(p,close.id,'basic','第一招')
  const first=q.slots![0].id
  q=bindSlot(q,close.id,'skill')
  q=bindSlot(q,close.id,'ultimate')
  q=bindSlot(q,far.id,'skill')
  q=bindSlot(q,far.id,'basic')
  assert.deepEqual(q.slots!.map(s=>s.role),['basic','skill','ultimate','skill','basic'])
  assert.equal(new Set(q.slots!.map(s=>s.id)).size,5)
  assert.equal(q.slots![1].name,close.name)
  assert.equal(p.slots,undefined)
  const ids=q.slots!.map(s=>s.id)
  q.actors[0].rig='ranger'
  const swapped=bindSlot(q,far.id,'ultimate',undefined,first)
  assert.deepEqual(swapped.slots!.map(s=>s.id),ids)
  assert.deepEqual(swapped.slots![0],{id:first,role:'ultimate',entry:far.id,name:'第一招'})
  assert.equal(q.slots![0].entry,close.id)
  const result=compose(swapped,0,1,3)
  assert.deepEqual(result.skills.slice(2).map(s=>s.pattern),['flight','sweep','flight'])
  assert.deepEqual(run(result,2).casts.map(c=>c.skill.pattern),['flight','sweep','flight'])
  const removed=unbindSlot(result,first)
  assert.deepEqual(removed.slots,result.slots!.slice(1))
  assert.deepEqual(removed.skills,result.skills)
  assert.deepEqual(removed.graph,result.graph)
})

test('同一个槽连续调用会生成独立可改的节点，原招与其它副本不受影响',async()=>{
  const base=project(),p=bindSlot(base,base.skills[0].id,'skill')
  const q=compose(p,0,0,0)
  assert.deepEqual(edges(q),[[2,3,'finish',false,0],[3,4,'finish',false,0]])
  assert.equal(new Set(q.skills.map(s=>s.id)).size,5)
  const sequence=run(q,2)
  assert.deepEqual(sequence.casts.map(c=>c.skill.id),q.skills.slice(2).map(s=>s.id))
  assert.ok(sequence.casts.every(c=>!c.passive&&c.contacts.some(k=>k.target===2)))
  assert.equal(run(q,0).casts.length,1)
  const edited=modify(q,q.skills[3].id,{power:1.35,area:2.3})
  assert.deepEqual(edited.skills.map(s=>s.area),[1.65,.9,1.65,2.3,1.65])
  assert.notEqual(q.skills[0].melee,q.skills[2].melee)
  assert.notEqual(q.skills[2].melee,q.skills[3].melee)
  assert.deepEqual((await readPack(await exportPack(edited,wasm),wasm)).project,edited)
})

test('中段入口只复制下游，接到主动主线末端，锁、动作、笔迹和命中/落空分支完整',()=>{
  const [root,entry,launch,follow,miss,react,other]=['起点','重击','上浮','下一招','保护','着地','旁支'].map(n=>createSkill(n))
  entry.animation={source:'clip',index:0,start:.15,end:1.2,speed:1.2}
  const p:Project={...emptyProject(),skills:[root,entry,launch,follow,miss,react,other],
    motions:[{id:'clip',filename:'action.bvh',data:'AA=='}],
    locks:[{id:entry.id,part:'action'},{id:follow.id,part:'casting'},{id:other.id,part:'body'}],
    ink:[{skillId:entry.id,part:'area',time:.2,strokes:[{points:[{x:.1,y:.2},{x:.5,y:.6}]}]}],
    graph:{positions:{[entry.id]:{x:560,y:200}},behaviors:{
      [launch.id]:{kind:'launch',distance:0,duration:.58,height:1},
      [miss.id]:{kind:'shield',duration:1.2},
    },edges:[
      {from:root.id,to:entry.id,when:'finish',passive:false,wait:.12},
      {from:root.id,to:other.id,when:'release',passive:true,wait:.09},
      {from:entry.id,to:launch.id,when:'contact',passive:true,wait:.05},
      {from:entry.id,to:miss.id,when:'miss',passive:true,wait:0},
      {from:entry.id,to:follow.id,when:'finish',passive:false,wait:.14},
      {from:launch.id,to:react.id,when:'finish',passive:false,wait:.02},
    ]}}
  const bound=bindSlot(bindSlot(p,entry.id,'basic'),other.id,'ultimate')
  const q=compose(bound,0,1),offset=p.skills.length
  const copied=(name:string)=>q.skills.slice(offset).find(s=>s.name===name)!.id
  assert.equal(q.skills[offset].name,entry.name)
  assert.equal(q.skills.length,13)
  assert.equal(q.skills.filter(s=>s.name===root.name).length,1)
  assert.equal(q.skills.filter(s=>s.name===other.name).length,2)
  assert.deepEqual(q.graph!.positions,p.graph!.positions)
  for(const edge of p.graph!.edges.slice(2)){
    const get=(id:string)=>copied(p.skills.find(s=>s.id===id)!.name)
    assert.ok(q.graph!.edges.some(e=>e.from===get(edge.from)&&e.to===get(edge.to)
      &&e.passive===edge.passive&&e.when===edge.when&&e.wait===edge.wait))
  }
  assert.deepEqual(q.graph!.edges.at(-1),{from:copied('下一招'),to:copied('旁支'),when:'finish',wait:0,passive:false})
  for(const source of [launch,miss]){
    const old=q.graph!.behaviors![source.id],fresh=q.graph!.behaviors![copied(source.name)]
    assert.deepEqual(fresh,old)
    assert.notEqual(fresh,old)
  }
  assert.deepEqual(q.motions,p.motions)
  assert.deepEqual(q.skills[offset].animation,entry.animation)
  assert.notEqual(q.skills[offset].animation,q.skills[1].animation)
  assert.deepEqual(q.locks.slice(p.locks.length),[
    {id:copied('重击'),part:'action'},{id:copied('下一招'),part:'casting'},{id:copied('旁支'),part:'body'},
  ])
  assert.throws(()=>modify(q,copied('重击'),{release:.6}),/锁定/)
  assert.deepEqual(q.ink,[p.ink![0],{...p.ink![0],skillId:copied('重击')}])
  assert.notEqual(q.ink![0].strokes[0].points,q.ink![1].strokes[0].points)
})

test('保留旧工程的 link，副本只执行重映射蓝图，跨次使用不会跳回原技能',()=>{
  const p=project(),[a,b]=p.skills
  a.link={next:b.id,when:'finish',wait:.1,passive:false}
  const q=compose(bindSlot(p,a.id,'skill'),0,0)
  assert.deepEqual(q.skills[0].link,a.link)
  assert.ok(q.skills.slice(2).every(s=>!s.link))
  assert.deepEqual(edges(q),[
    [0,1,'finish',false,.1],[2,3,'finish',false,.1],[3,4,'finish',false,0],[4,5,'finish',false,.1],
  ])
  assert.deepEqual(run(q,2).casts.map(c=>c.skill.id),q.skills.slice(2).map(s=>s.id))
  const modern=compose({...bindSlot(p,a.id,'basic'),graph:{positions:{},edges:[]}},0)
  assert.equal(modern.skills.length,3)
  assert.deepEqual(modern.graph!.edges,[])
})

test('仅在确实需要接下一组时拒绝多条主动结束连线，不能误选分支',()=>{
  const p=project()
  p.skills.push(createSkill('另一条主线'))
  p.graph={positions:{},edges:p.skills.slice(1).map(s=>({
    from:p.skills[0].id,to:s.id,when:'finish',passive:false,wait:0,
  }))}
  const q=bindSlot(p,p.skills[0].id,'skill')
  assert.equal(compose(q,0).skills.length,6)
  const before=structuredClone(q),id=q.slots![0].id
  assert.throws(()=>composeSlots(q,[id,id]),/多条主动/)
  assert.deepEqual(q,before)
  const single=structuredClone(q)
  single.graph!.edges[1].passive=true
  const result=compose(single,0,0)
  assert.deepEqual(edges(result).filter(([,to])=>to===6),[[4,6,'finish',false,0]])
})

test('横扫结束并行放光和开盾时接在光束之后，不因护盾时长、连线顺序或被动标记改变时间',()=>{
  const p=project()
  const skill=(id:string)=>({...createSkill(id,id),release:.5,recovery:.5,count:1,effect:'none' as const})
  p.skills=[{...skill('arc'),action:'sweep',pattern:'sweep',target:'self'},skill('dart'),skill('glint'),skill('step')]
  const arc=bindSlot(p,'arc','skill'),both=bindSlot(arc,'step','basic')
  for(const reverse of [false,true])for(const passive of [false,true]){
    const out=[{from:'arc',to:'dart',when:'finish' as const,passive:false,wait:0},
      {from:'arc',to:'glint',when:'finish' as const,passive,wait:0}]
    const source:Project={...both,graph:{edges:reverse?out.reverse():out,positions:{},behaviors:{
      glint:{kind:'shield',duration:4},step:{kind:'dash',distance:.6,height:0,duration:.35},
    }}}
    const added=compose(source,0,1)
    const standalone=projectSlots(source,source.slots!.map(s=>s.id))
    for(const q of [added,standalone]){
      const offset=q.skills.length-4
      const [start,...rest]=q.skills.slice(offset)
      const dart=rest.find(s=>s.name==='dart')!,step=rest.find(s=>s.name==='step')!
      assert.deepEqual(q.graph!.edges.at(-1),{from:dart.id,to:step.id,when:'finish',passive:false,wait:0})
      assert.equal(q.graph!.edges.filter(e=>e.from===start.id).length,2)
      const timeline=run(q,offset).casts
      const shield=timeline.find(c=>c.behavior?.kind==='shield')!
      assert.ok(shield.passive)
      assert.equal(shield.start,1)
      assert.equal(timeline.find(c=>c.skill.id===dart.id)!.start,1)
      assert.equal(timeline.find(c=>c.skill.id===step.id)!.start,2)
    }
  }
})

test('只有一条结束连线去位移行为时，后续仍等位移结束',()=>{
  const p=project()
  const [first,next]=p.skills,move=createSkill('移步')
  p.skills.push(move)
  p.graph={edges:[{from:first.id,to:move.id,when:'finish',passive:false,wait:.1}],positions:{},
    behaviors:{[move.id]:{kind:'dash',distance:.5,height:0,duration:.35}}}
  const q=compose(bindSlot(bindSlot(p,first.id,'basic'),next.id,'skill'),0,1)
  assert.deepEqual(edges(q).at(-1),[4,5,'finish',false,0])
  const [,movement,last]=run(q,3).casts
  assert.equal(movement.behavior?.kind,'dash')
  assert.equal(last.start,movement.start+.35)
})

test('容量按实际子树累计，拒绝超限、空序列与失效位置，失败无损',()=>{
  let p=project()
  const [a,b]=p.skills
  a.link={next:b.id,when:'finish',wait:0,passive:false}
  for(let i=0;i<16;i++)p=bindSlot(p,a.id,'skill')
  const id=p.slots![0].id,before=structuredClone(p)
  assert.equal(composeSlots(p,Array(7).fill(id)).skills.length,16)
  assert.throws(()=>composeSlots(p,Array(8).fill(id)),/16/)
  assert.throws(()=>bindSlot(p,b.id,'ultimate'),/16/)
  assert.equal(bindSlot(p,b.id,'basic','新名字',id).slots![0].id,id)
  assert.throws(()=>bindSlot(p,'missing','basic'),/入口/)
  assert.throws(()=>bindSlot(p,b.id,'basic','换绑','missing'),/换绑/)
  assert.throws(()=>bindSlot(p,b.id,'skill',' ',id),/名称/)
  assert.throws(()=>bindSlot(p,b.id,'skill','长'.repeat(33),id),/名称/)
  assert.throws(()=>composeSlots(p,[]),/选择/)
  assert.throws(()=>composeSlots(p,[id,'missing']),/绑定/)
  assert.throws(()=>unbindSlot(p,'missing'),/移除/)
  assert.deepEqual(p,before)
})

test('宿主从满载工程独立实例化 16 次，工作台追加才占原工程容量',()=>{
  const original=project()
  while(original.skills.length<16)original.skills.push(createSkill('其它技能'))
  const p=bindSlot(original,original.skills[0].id,'skill')
  const before=structuredClone(p),id=p.slots![0].id
  assert.throws(()=>composeSlots(p,[id]),/16/)
  const standalone=projectSlots(p,Array(16).fill(id))
  assert.equal(standalone.skills.length,16)
  assert.equal(standalone.slots,undefined)
  assert.equal(standalone.graph!.edges.length,15)
  assert.ok(standalone.skills.every(s=>!p.skills.some(old=>s.id===old.id)))
  assert.deepEqual(run(standalone,0).casts.map(c=>c.skill.id),standalone.skills.map(s=>s.id))
  assert.throws(()=>projectSlots(p,Array(17).fill(id)),/16/)
  assert.deepEqual(p,before)
})

test('独立工程保留命中分支、动作裁剪、锁和笔迹，剔除原稿和未使用的附件',async()=>{
  const draft=fighterEdit(emptyProject(),'突进到对手身边，普攻，接上挑击飞，落地再接强化普攻')!.project
  const [dash,first,,launch,end]=draft.skills
  const ignored=createSkill('未选取')
  draft.skills.push(ignored)
  draft.sketchSource='{"original":true}'
  draft.graph!.positions[ignored.id]={x:50,y:70}
  draft.graph!.behaviors![ignored.id]={kind:'shield',duration:.6}
  draft.locks=[{id:first.id,part:'body'},{id:ignored.id,part:'action'}]
  draft.ink=[first,ignored].map(s=>({skillId:s.id,part:'area',time:.25,strokes:[{points:[{x:.1,y:.2}]}]}))
  draft.motions=['used','unused'].map(id=>({id,filename:id+'.bvh',data:'AA=='}))
  end.animation={source:'used',index:0,start:.1,end:1.3,speed:1.2}
  const p=bindSlot(draft,dash.id,'ultimate')
  const before=structuredClone(p)
  const q=projectSlots(p,[p.slots![0].id])
  assert.deepEqual(p,before)
  assert.equal(q.skills.length,5)
  assert.equal(q.sketchSource,undefined)
  assert.deepEqual(q.graph!.positions,{})
  assert.deepEqual(q.graph!.behaviors,{[q.skills[0].id]:p.graph!.behaviors![dash.id],[q.skills[3].id]:p.graph!.behaviors![launch.id]})
  assert.deepEqual(q.locks,[{id:q.skills[1].id,part:'body'}])
  assert.deepEqual(q.ink,[{...p.ink![0],skillId:q.skills[1].id}])
  assert.deepEqual(q.motions,[p.motions![0]])
  assert.deepEqual(q.skills[4].animation,end.animation)
  assert.deepEqual((await readPack(await exportPack(q,wasm),wasm)).project,q)
  assert.deepEqual(run(q,0).casts.map(c=>c.skill.id),q.skills.map(s=>s.id))
  assert.deepEqual(run(q,0).casts[3].targets,[2])
  const miss=structuredClone(q)
  for(const actor of miss.actors.slice(1))actor.pos=pt(20,0)
  assert.deepEqual(run(miss,0).casts.map(c=>c.skill.id),q.skills.slice(0,3).map(s=>s.id))
})
