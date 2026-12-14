// Exercise the existing editor commands against saved, independently read takes.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {sub} from '../../../actors/math.mjs'
import {edited,controls} from '../../studio/edit.mjs'
import {hash} from '../recheck/replay.mjs'
import {createSession} from '../../../index.mjs'

const [dir]=process.argv.slice(2)
const read=async name=>JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))
const report=await read('report'),layout=await read('layout')
assert.ok(report.verified)
const {actor:id,crate}=report.port.extras
const take=await read('source-walk.take')
const session=createSession(take)
function apply(action,subject,value){
  const input=hash(session.project)
  const selection=controls(session.project).find(v=>v.action===action&&v.id===subject)
  assert.ok(selection,'工作台中缺少 '+action)
  const version=session.propose(edited(session.project,{action,id:subject,value}))
  assert.equal(hash(session.project),input)
  session.approve(version.id)
  const next=hash(session.project)
  session.approve(session.undo().id)
  assert.equal(hash(session.project),input)
  session.approve(session.redo().id)
  assert.equal(hash(session.project),next)
  console.log(selection.label,'确认、撤销、重做一致')
}
async function verify(index){
  const found=await read(index+'-port.take')
  assert.equal(hash(found),report.routes[index].sourceHash)
  for(const key of ['systems','frames','dynamicIds']){
    assert.equal(hash(session.project[key]),hash(found[key]),index+' · '+key)
  }
  console.log(found.title,'与保存版物理输入一致')
}
apply('sole',id,[0,0,0])
apply('calf',id)
await verify(0)
apply('actor',id,layout.routes[1].offset)
await verify(1)
const p=session.project.systems.rigid.bodies.find(b=>b.id===crate).position
apply('move',crate,sub(layout.routes[2].boxPosition,p))
await verify(2)
