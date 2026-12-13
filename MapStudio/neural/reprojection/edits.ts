/** 只在指定的新目录操作副本。用 SDK 的候选、采用、撤销和重做生成可继续编辑的测试现场。 */
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join,resolve,relative} from 'node:path'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {unzipSync,zipSync,strToU8,strFromU8} from 'fflate'
import {Session} from '../../sdk/session.js'
import {blank,type World,type NewNode} from '../../sdk/model.js'

const [input,destination]=process.argv.slice(2)
const out=resolve(destination)
assert(relative(resolve('..'),out).startsWith('..')||/^[A-Za-z]:/.test(relative(resolve('..'),out)))
mkdirSync(out,{recursive:false})
const hash=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex')
const pack=(world:World,files:Record<string,Uint8Array>={})=>zipSync({...files,'world.json':strToU8(JSON.stringify(world))})
const report:unknown[]=[]
function save(s:Session,name:string,files?:Record<string,Uint8Array>){
  const data=pack(s.world,files)
  assert.deepEqual(new Session(JSON.parse(strFromU8(unzipSync(data)['world.json']))).world,s.world)
  writeFileSync(join(out,name+'.zaojing'),data,{flag:'wx'})
  report.push({name,revision:s.revision,objects:s.world.nodes.length,sha256:hash(data)})
}
function edit(s:Session,id:string,name:string,files?:Record<string,Uint8Array>){
  const before=s.world, original=s.world.nodes.find(n=>n.id===id)!
  const op={op:'replace',node:{...original,tint:'#55baac'}} as const
  const draft=s.propose([op],'试换颜色')
  assert.equal(s.world,before)
  assert.notDeepEqual(draft.world,before)
  s.discard(draft.id)
  assert.equal(s.world,before)
  assert.throws(()=>s.approve(draft.id))
  const proposal=s.propose([op],'采用新颜色')
  assert.equal(s.world,before)
  s.approve(proposal.id)
  save(s,name+'-paint',files)
  const next=s.world
  const undo=s.undo()
  assert.equal(s.world,next)
  assert.deepEqual(undo.world,before)
  s.approve(undo.id)
  assert.deepEqual(s.world,before)
  save(s,name+'-undo',files)
  s.approve(s.redo().id)
  assert.deepEqual(s.world,next)
}
const scene=new Session(blank('遮挡与再显露',347,'map_return'))
const box=(id:string,name:string,x:number,z:number,w:number,h:number,d:number,tint:string):NewNode=>({
  id,name,position:[x,0,z],snap:'absolute',tint,body:{kind:'shape',shape:'box',width:w,depth:d,height:h}
})
const objects=[
  box('panel','远墙',0,-3,17,5,.25,'#879dbc'),
  box('pillar','近柱',-.5,1,1.1,4,.85,'#bd6045'),
  box('plinth','矮台',1.5,-1,1.8,1.45,1.6,'#e2be72'),
  box('marker','细柱',-2.2,-1,.14,2.8,.22,'#518688')
]
save(scene,'empty')
const add=scene.propose(objects.map(node=>({op:'insert',node})),'搭建遮挡对照')
assert.equal(scene.world.nodes.length,0)
scene.approve(add.id)
save(scene,'built')
edit(scene,'pillar','built')
const move=scene.propose(scene.world.nodes.filter(n=>n.id==='pillar'||n.id==='plinth').map(n=>({
  op:'replace',node:{...n,position:[n.id==='pillar'?1.5:-.5,0,n.position[2]]}
})),'交换横向位置')
scene.approve(move.id)
save(scene,'swapped')
scene.approve(scene.undo().id)
save(scene,'restored')

const original=readFileSync(input),files=unzipSync(original)
const existing=new Session(JSON.parse(strFromU8(files['world.json'])))
const target=existing.world.nodes.find(n=>!n.locked&&n.body.kind==='prop'&&n.tint!=='#55baac')!
edit(existing,target.id,'existing',files)
assert.equal(hash(readFileSync(input)),hash(original))
writeFileSync(join(out,'audit.json'),JSON.stringify({input,original:hash(original),target:target.id,
  checks:['discard','stale','approve','undo','redo','reload','sourceUnchanged'],files:report},null,2))
console.log('工程复测通过',report.length)
