import {test} from 'node:test'
import assert from 'node:assert/strict'
import {attachNode,graphOf,graphRoot,removeNode,reviseGraph} from '../sdk/board.js'
import {createSkill,emptyProject,Session,type Project} from '../sdk/document.js'
import type {GraphEdge} from '../sdk/graph.js'

const edge=(from:string,to:string):GraphEdge=>({from,to,when:'contact',wait:.2,passive:true})
function legacy(){
  const p=emptyProject()
  p.skills=['a','b','c','d','e'].map(id=>createSkill(id,id))
  p.skills[0].link={next:'b',when:'contact',wait:.2,passive:true}
  p.skills[1].link={next:'c',when:'finish',wait:0,passive:false}
  return p
}
function tree(){
  return reviseGraph(legacy(),[edge('a','b'),edge('a','d'),edge('b','c'),edge('b','e')],
    {a:{x:0,y:-40},b:{x:103.5,y:317},e:{x:220,y:315}})
}

test('任意命名的新技能、已有入口或行为都可以作后续。接线不改原稿或绕开锁定',()=>{
  const p=legacy(),original=structuredClone(p)
  const child={...createSkill('回声','echo'),count:3,speed:8}
  const q=attachNode(p,'b','miss',{skill:child},{wait:.12,passive:true})
  const r=attachNode(q,'echo','release','d')
  const out=attachNode(r,'d','finish',{skill:createSkill('等一下','tail'),behavior:{kind:'delay',duration:.35}})
  assert.equal(graphRoot(out,'tail'),'a')
  assert.deepEqual(out.graph?.behaviors?.tail,{kind:'delay',duration:.35})
  assert.deepEqual(out.skills.find(s=>s.id===child.id),child)
  assert.deepEqual(graphOf(q).edges.at(-1),{from:'b',to:'echo',when:'miss',wait:.12,passive:true})
  assert.deepEqual(p,original)
  assert.throws(()=>attachNode(p,'a','contact','b'))
  assert.throws(()=>attachNode(q,'echo','finish','a'))
  assert.throws(()=>attachNode({...p,locks:[{id:'b',part:'casting'}]},'b','miss',{skill:child}),/锁定/)
})

test('只读展开旧联动，首招按父节点追溯，第一次编辑后统一清除 link',()=>{
  const p=legacy(),before=structuredClone(p)
  const g=graphOf(p)
  assert.deepEqual(g,{edges:[edge('a','b'),{from:'b',to:'c',when:'finish',wait:0,passive:false}],positions:{}})
  assert.equal(graphRoot(p,'c'),'a')
  assert.equal(graphRoot(p,'d'),'d')
  const q=reviseGraph(p,g.edges,g.positions)
  assert.equal(graphOf(q),q.graph)
  assert.deepEqual(q.graph,g)
  assert.ok(q.skills.every(s=>!Object.hasOwn(s,'link')))
  g.edges[0].wait=8
  assert.equal(q.graph!.edges[0].wait,.2)
  assert.deepEqual(p,before)
})

test('已有空图忽略遗留 link，改图后不再产生隐藏联动',()=>{
  const p=legacy()
  p.graph={edges:[],positions:{}}
  assert.equal(graphRoot(p,'c'),'c')
  const q=reviseGraph(p,[edge('d','b')],{})
  assert.equal(graphRoot(q,'b'),'d')
  assert.equal(graphRoot(q,'c'),'c')
  assert.ok(q.skills.every(s=>!Object.hasOwn(s,'link')))
})

test('旧工程共享、循环与断链不静默截断，非法新边和坐标不写回',()=>{
  const p=legacy()
  p.skills[3].link={...p.skills[0].link!}
  assert.throws(()=>graphOf(p),/共享/)
  assert.throws(()=>reviseGraph(p,[],{}),/共享/)
  p.skills[3].link=undefined
  p.skills[2].link={...p.skills[0].link!,next:'a'}
  assert.throws(()=>graphOf(p),/循环/)
  p.skills[2].link.next='missing'
  assert.throws(()=>graphOf(p),/不存在/)
  const q=tree(),before=structuredClone(q)
  assert.throws(()=>reviseGraph(q,[edge('a','b'),edge('b','a')],{}),/循环/)
  assert.throws(()=>reviseGraph(q,[edge('a','b'),edge('c','b')],{}),/输入连线/)
  assert.throws(()=>reviseGraph(q,[],{a:{x:Infinity,y:0}}),/位置/)
  assert.throws(()=>reviseGraph(q,[],{z:{x:0,y:0}}),/不存在/)
  assert.deepEqual(q,before)
})

test('释放规则锁覆盖旧联动迁移、增删边、条件、顺序，允许独立移动节点',()=>{
  const p=legacy()
  p.locks=[{id:'a',part:'casting'},{id:'e',part:'casting'}]
  const old=graphOf(p)
  assert.throws(()=>reviseGraph(p,[],{}),/释放规则已锁定/)
  assert.throws(()=>reviseGraph(p,[...old.edges,edge('e','d')],{}),/释放规则已锁定/)
  const edited=reviseGraph(p,[edge('a','b'),edge('b','e')],{a:{x:-8,y:26}})
  assert.equal(graphRoot(edited,'e'),'a')
  assert.deepEqual(edited.locks,p.locks)
  const q=tree(),{edges}=graphOf(q)
  q.locks=[{id:'a',part:'casting'}]
  for(const change of [{to:'e'},{passive:false},{wait:1},{when:'active' as const}])
    assert.throws(()=>reviseGraph(q,[{...edges[0],...change},edges[1]],{}),/已锁定/)
  assert.throws(()=>reviseGraph(q,[edges[1],edges[0]],{}),/已锁定/)
  const rearranged=reviseGraph(q,[edges[2],edges[0],edges[3],edges[1]],{a:{x:10,y:10}})
  assert.deepEqual(rearranged.graph!.positions.a,{x:10,y:10})
})

test('删除中间节点只断开相邻连线，分支保留，可撤销',()=>{
  const p=tree()
  const session=new Session(p)
  const q=removeNode(p,'b')
  assert.deepEqual(q.skills.map(s=>s.id),['a','c','d','e'])
  assert.deepEqual(q.graph!.edges,[edge('a','d')])
  assert.deepEqual(q.graph!.positions,{a:{x:0,y:-40},e:{x:220,y:315}})
  assert.equal(graphRoot(q,'d'),'a')
  assert.equal(graphRoot(q,'e'),'e')
  assert.equal(graphRoot(q,'c'),'c')
  session.propose(q)
  session.accept()
  session.undo()
  assert.deepEqual(session.current,p)
})

test('删节点检查自身所有锁与前驱规则锁，旧工程也能删至空图',()=>{
  const p=legacy()
  p.locks=[{id:'a',part:'casting'},{id:'c',part:'body'}]
  assert.throws(()=>removeNode(p,'a'),/锁定/)
  assert.throws(()=>removeNode(p,'b'),/释放规则已锁定/)
  assert.throws(()=>removeNode(p,'c'),/锁定/)
  assert.throws(()=>removeNode(p,'missing'),/找不到/)
  let q:Project=legacy()
  for(const id of ['c','b','a','d','e'])q=removeNode(q,id)
  assert.deepEqual(q.graph,{edges:[],positions:{}})
  assert.deepEqual(q.skills,[])
})
