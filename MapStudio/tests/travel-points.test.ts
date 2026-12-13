import assert from 'node:assert/strict'
import {test} from 'node:test'
import {exchangeNavigation,readRouteFile} from '../app/travel-points.js'
import {projectChanges} from '../app/project-layers.js'
import {openProject,saveProject} from '../app/files.js'
import {blank,readWorld,navigationSchema} from '../sdk/index.js'

const bytes=(data:unknown)=>new TextEncoder().encode(JSON.stringify(data))
const line={format:'zaojing/navigation@1',worldId:'id',
  markers:[{id:'gate',at:[0,1]},{id:'corner',at:[4,1]},{id:'camp',at:[4,3]}],
  links:[{id:'start',from:'gate',to:'corner'},{id:'finish',from:'corner',to:'camp'}]}

test('用首尾地点试走，保留途中标记和单向通行约定',()=>{
  const input=bytes(line)
  const read=readRouteFile(input,'id')
  assert.deepEqual(read?.pair,['gate','camp'])
  assert.equal(read?.data?.links.length,2)
  assert.equal(read?.data?.links[1].twoWay,false)
  assert.deepEqual(input,bytes(line))
})

test('导出优先保留随图的标记、区域和连线，临时试走只随没有附件的当前版本导出',()=>{
  const world=readWorld(blank('试试',84,'id'))
  const probe={world,data:navigationSchema.parse({worldId:'id',markers:[{id:'A',at:[0,0]},{id:'B',at:[1,1]}]})}
  const region={id:'park',area:[[0,0],[1,0],[0,1]]}
  for(const saved of [line,{...line,markers:line.markers.slice(0,1),links:[]},{worldId:'id',regions:[region]}]){
    const raw=bytes(saved)
    assert.deepEqual(exchangeNavigation(world,raw),navigationSchema.parse(saved))
    assert.deepEqual(exchangeNavigation(world,raw,probe),navigationSchema.parse(saved))
    assert.deepEqual(raw,bytes(saved))
  }
  assert.equal(exchangeNavigation(world,undefined,probe),probe.data)
  assert.equal(exchangeNavigation({...world},undefined,probe),undefined)
  for(const raw of [new Uint8Array([0xff]),bytes({...line,worldId:'wrong'}),bytes({...line,markers:[]})]){
    assert.throws(()=>exchangeNavigation(world,raw,probe),/无法完整导出/)
  }
})

test('同一工程对比实际物件与配方变化，不同工程的重名编号仍然独立',()=>{
  const scene=readWorld({...blank('空白',1,'old'),nodes:[{id:'item',name:'桌',body:{kind:'shape',shape:'box'}}]})
  const prior=new Map([['navigation.json',bytes(line)],['tools/card',bytes([1])]])
  const media=new Map()
  const newer=readWorld({...scene,nodes:[{...scene.nodes[0],name:'圆桌'}]})
  const extensions=new Map([['navigation.json',bytes(line)],['tools/card',bytes([2])]])
  assert.deepEqual(projectChanges(scene,prior,{world:newer,media,extensions}),
    {modified:['item'],added:[],removed:[],fields:['attachments']})
  assert.deepEqual(projectChanges(scene,prior,{world:scene,media,extensions:new Map([['tools/card',bytes([1])]])}),
    {modified:[],added:[],removed:[],fields:['navigation']})
  assert.deepEqual(projectChanges(scene,prior,{world:{...scene,id:'new'},media,extensions:prior}),
    {modified:[],added:['item'],removed:['item'],fields:[]})
})

test('地图错配、无效连线和不完整的标记不能当成可走路线',()=>{
  assert.ok(readRouteFile(bytes(line),'other')?.error)
  assert.ok(readRouteFile(bytes({...line,markers:line.markers.slice(1)}),'id')?.error)
  assert.ok(readRouteFile(new Uint8Array(4),'id')?.error)
  assert.equal(readRouteFile(bytes({...line,links:[],markers:line.markers.slice(0,1)}),'id'),undefined)
  assert.equal(readRouteFile(undefined,'id'),undefined)
})

test('路线读取失败时照样能重存原附件和其他配方',async()=>{
  const scene=blank('空白',84,'id')
  for(const content of [bytes(line),bytes({...line,worldId:'other'}),new Uint8Array([1,2,0])]){
    const extras=new Map([['navigation.json',content],['parts/recipe.bin',new Uint8Array([9,7,2])]])
    const zipped=await saveProject(scene,new Map(),extras)
    const restored=await openProject(new File([zipped],'trial.zaojing'))
    assert.deepEqual(restored.extensions,extras)
  }
})
