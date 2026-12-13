import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {unzipSync,zipSync,strFromU8,strToU8} from 'fflate'
import {openProject} from '../app/files.js'
import {createSkill,emptyProject,projectSchema,Session,type Project} from '../sdk/document.js'
import {exportPack,readPack} from '../sdk/pack.js'
import type {GraphEdge} from '../sdk/graph.js'

const wasm=await readFile(new URL('../public/runtime.wasm',import.meta.url))
function edge(from:string,to:string):GraphEdge{
  return {from,to,when:'contact',wait:.15,passive:false}
}
function fixture(){
  const p=emptyProject()
  p.skills=['a','b','c','d'].map(id=>createSkill('第 '+id+' 招',id))
  p.skills[0].prop='fan'
  p.skills[2].pattern='field'
  p.skills[2].target='self'
  p.locks=[{id:'d',part:'body'}]
  return {...p,graph:{
    edges:[edge('a','b'),{...edge('a','c'),when:'release',wait:0,passive:true},
      {...edge('c','d'),when:'active',wait:.75}],
    positions:{a:{x:-120.5,y:0},c:{x:211.25,y:88.125}}
  }} satisfies Project
}

test('有分支和稀疏布局的 .skillproject 及 .skillpack 由工作台入口往返',async()=>{
  const p=fixture()
  const data=JSON.stringify(projectSchema.parse(p),null,2)
  const doc=await openProject(new File([data],'分支.skillproject'))
  assert.deepEqual(doc,p)
  const bytes=await exportPack(doc,wasm)
  const packed=await readPack(bytes,wasm)
  assert.equal(packed.hasChecksums,true)
  assert.deepEqual(packed.project,p)
  const restored=await openProject(new File([bytes],'分支.skillpack'))
  assert.deepEqual(restored,p)
  const session=new Session(restored)
  session.propose({...restored,graph:{edges:[],positions:{}}})
  session.accept()
  session.undo()
  assert.deepEqual(session.current,p)
})

test('图模式以空边表为准，旧 link 不再形成有效引用，普通工程仍检查 link',async()=>{
  const p:Project=fixture()
  p.skills[0].link={next:'removed',when:'miss',wait:0,passive:true}
  p.graph={edges:[],positions:{}}
  assert.deepEqual((await readPack(await exportPack(p,wasm))).project,p)
  delete p.graph
  assert.equal(projectSchema.safeParse(p).success,false)
  p.skills[0].link.next='b'
  const old=(await readPack(await exportPack(p,wasm))).project
  assert.deepEqual(old,p)
  assert.ok(!Object.hasOwn(old,'graph'))
})

test('坐标可以缺省，已有坐标必须是有限像素并引用工程中的技能',()=>{
  const p=fixture()
  const parse=(positions:unknown)=>projectSchema.safeParse({...p,graph:{...p.graph,positions}})
  assert.deepEqual(projectSchema.parse({...p,graph:{edges:[]}}).graph?.positions,{})
  for(const positions of [
    {ghost:{x:10,y:0}}, {a:{x:Infinity,y:0}}, {a:{x:0,y:NaN}},
    {b:{x:'0',y:0}}, {a:{x:0}}, {b:{x:0,y:0,z:0}}, {['__proto__']:{x:1,y:1}}, []
  ])assert.equal(parse(positions).success,false)
})

test('禁止悬空、自环、重复、双入边及与首招不相连的环路',async()=>{
  const p=fixture()
  const invalid=[
    [edge('ghost','b')],[edge('a','ghost')],[edge('c','c')],
    [edge('a','b'),edge('a','b')],[edge('a','c'),edge('b','c')],
    [edge('a','b'),edge('d','c'),edge('c','d')],
    [{...edge('a','b'),wait:15.01}]
  ]
  for(const edges of invalid){
    const bad={...p,graph:{edges,positions:{}}}
    const checked=projectSchema.safeParse(bad)
    assert.equal(checked.success,false)
    assert.deepEqual(checked.error.issues[0].path.slice(0,2),['graph','edges'])
    await assert.rejects(exportPack(bad,wasm))
    await assert.rejects(openProject(new File([JSON.stringify(bad)],'无效.skillproject')))
  }
})

test('历史无校验和技能包仍校验图结构',async()=>{
  const p=fixture()
  const files=unzipSync(await exportPack(p,wasm))
  const manifest=JSON.parse(strFromU8(files['manifest.json']))
  delete manifest.sha256
  files['manifest.json']=strToU8(JSON.stringify(manifest))
  p.graph.edges.push(edge('d','a'))
  files['project.json']=strToU8(JSON.stringify(p))
  const corrupted=zipSync(files)
  await assert.rejects(readPack(corrupted,wasm),/循环/)
  await assert.rejects(openProject(new File([new Uint8Array(corrupted)],'旧包.skillpack')),/循环/)
})
