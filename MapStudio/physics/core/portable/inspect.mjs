// Run after unpacking. This command does not write the source or a cache.
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {createTake,createSession} from './physics/index.mjs'
import {reblock} from './physics/core/placement/index.mjs'
import {bindTake} from './physics/core/bind/index.mjs'
import {openCache} from './physics/core/cache/index.mjs'
import {edited} from './physics/core/studio/edit.mjs'
import {walkingPreview,corridorSample} from './physics/core/grade/preview.mjs'

const load=async key=>JSON.parse(await readFile(new URL('takes/'+key+'.take.json',import.meta.url),'utf8'))
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
assert.equal(typeof bindTake,'function')
assert.equal(typeof openCache,'function')
function check(project){
  const clock=createTake(project)
  const ids=[],events=[],marks=[],supports=[]
  try{
    for(let tick=0;tick<clock.length;tick++){
      const frame=clock.at(tick)
      ids.push(hash(frame))
      for(const event of frame.events)if(['grasp.transfer','grasp.release','scene.landed','grasp.miss'].includes(event.type))
        events.push([event.type,tick])
      if(frame.channels.cloth?.items.some(m=>m.metrics.hits.length))marks.push(tick)
      if(frame.channels.actors?.some(a=>a.contacts.some(c=>c.kind==='seat'&&c.touching)))supports.push(tick)
    }
    for(const p of [.9,.35,.1,.65,1]){const i=Math.floor((clock.length-1)*p);assert.equal(hash(clock.at(i)),ids[i])}
    return {hash:hash(ids),frames:ids.length,events,cloth:marks.length,seat:supports.length}
  }finally{clock.dispose()}
}
for(const name of ['dock','0','1']){
  const source=await load(name+'.original'),editor=createSession(source)
  const cue=source.systems.scene.scene.interactions.find(c=>c.kind==='handoff')
  const id=cue?.receiver.actor??source.frames[0].actors[0].id
  const preview=editor.propose(reblock(source,{id,offset:[0,0,cue ? .2 : .75]}).project)
  const before=check(source),after=check(preview.project)
  assert.equal(hash(preview.project),hash(await load(name+'.moved')))
  assert.notEqual(before.hash,after.hash)
  if(cue){
    assert(before.events.some(([key])=>key==='grasp.transfer'))
    assert(after.events.some(([key])=>key==='scene.landed'))
  }else assert(before.cloth>0&&after.cloth===0)
  assert.equal(hash(editor.project),hash(source))
  editor.approve(preview.id)
  const undo=editor.undo()
  assert.equal(check(undo.project).hash,before.hash)
  editor.approve(undo.id)
  console.log(source.title,JSON.stringify({before,after,undo:true}))
}
const seated=await load('bench.original'),session=createSession(seated)
const original=check(seated)
assert.equal(original.seat,240)
for(const action of ['actor','linked']){
  const id=seated.frames[0].actors[0].id
  const proposed=session.propose(edited(seated,{action,id,value:[1,0,0]}))
  assert.equal(hash(proposed.project),hash(await load('bench.'+action)))
  assert.equal(hash(session.project),hash(seated))
  session.approve(proposed.id)
  const after=check(session.project)
  assert.equal(after.seat,action==='actor'?0:original.seat)
  const undo=session.undo()
  session.approve(undo.id)
  assert.equal(hash(session.project),hash(seated))
  console.log(seated.title,JSON.stringify({action,original,after,undo:true}))
}
const readGrade=async name=>JSON.parse(await readFile(new URL('grade/'+name+'.json',import.meta.url),'utf8'))
const corridor=await readGrade('ground')
const floor={revision:corridor.revision,sample:corridorSample(corridor)}
for(const edition of ['original','moved']){
  const take=await load('dock.'+edition)
  const {before,after}=walkingPreview(take,take.frames[0].actors[0].id,floor)
  for(const [key,pose] of [['flat',before],['grade',after]]){
    assert.deepEqual(pose.frames,(await readGrade(edition+'.'+key+'.take')).frames)
  }
  console.log(edition,after.frames.length,'帧贴坡重算通过')
}
