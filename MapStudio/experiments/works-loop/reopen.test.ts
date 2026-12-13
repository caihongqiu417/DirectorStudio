// Run from MapStudio with node --import tsx --test experiments/works-loop/reopen.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import {assetSchema,blank,worldSchema} from '../../sdk/model.js'
import {bend,Editor,materialize,report} from './author.js'
import {example,rules,stockCount,stockTime} from './content.js'
import {graphSchema} from './flow.js'

// No GPU or model files required. Provide only the asset dimensions used by
// compile(), then simulate a recipe written by a different JS runtime.
function fixture(){
  const world=blank(),graph=graphSchema.parse(example())
  const [a,b]=graph.stations
  b.at[1]=a.at[1]
  graph.links[0].via=bend(a,b,-2)
  const nodes=materialize(graph,rules,report(world,graph,rules),stockTime,stockCount)
  const ids=new Set(nodes.flatMap(n=>n.body.kind==='prop'?[n.body.asset]:[]))
  const assets=[...ids].map((id,i)=>assetSchema.parse({id,name:id,height:1,radius:1,
    hash:i.toString(16).padStart(64,'0'),source:'test',license:'test'}))
  const belt=nodes.find(n=>n.rotation[1]!==0)!
  belt.rotation[1]+=Number.EPSILON*Math.abs(belt.rotation[1])
  const encode=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value))
  const navigation=encode({format:'zaojing/navigation@1',worldId:world.id,
    markers:[{id:'start',at:[-10,9]},{id:'end',at:[9,-9]}]})
  const extensions=new Map([['transport.json',encode({graph,nodes})],['navigation.json',navigation]])
  const project={world:worldSchema.parse({...world,nodes,assets}),media:new Map(),extensions}
  const live=project.world.nodes.find(n=>n.id===belt.id)!
  const open=()=>new Editor(project,new Map(),rules,stockTime,stockCount)
  return {open,project,live,graph,nodes,belt,navigation,encode}
}

test('重算容忍浮点舍入，改线前后完整保留独立导航附件',()=>{
  const {open,project,graph,navigation}=fixture()
  const editor=open()
  assert.deepEqual(editor.project().extensions,project.extensions)
  graph.links[0].via=bend(graph.stations[0],graph.stations[1],-1)
  const preview=editor.change(graph,'横移').p
  assert.deepEqual(editor.project().extensions,project.extensions)
  editor.session.discard(preview.id)
  assert.deepEqual(editor.project().extensions,project.extensions)
  editor.session.approve(editor.change(graph,'横移').p.id)
  const saved=editor.project()
  const reopened=new Editor(saved,new Map(),rules,stockTime,stockCount)
  assert.deepEqual(reopened.data().graph,graph)
  assert.deepEqual(reopened.project().extensions!.get('navigation.json'),navigation)
})

test('即使只改动一个浮点间距，也不能覆盖玩家的实际改动',()=>{
  const {live,open}=fixture()
  live.rotation[1]+=Number.EPSILON*Math.abs(live.rotation[1])
  assert.throws(open,/关联部件/)
})

test('配方与实际对象一起变动也必须通过重新生成校验',()=>{
  const {open,project,live,graph,nodes,belt,encode}=fixture()
  live.position[0]+=0.001
  belt.position[0]=live.position[0]
  project.extensions.set('transport.json',encode({graph,nodes}))
  assert.throws(open,/关联部件/)
})
