// Readback and undo/redo of the host-side IK requests through the shared clock.
import {createTimeline} from '../core/index.mjs'
import {createSystem as sceneSystem,loadScene} from '../scene/index.mjs'
import {createSystem} from './index.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

const file=name=>path.join(process.env.MAP_DIST,name+'.json')
const read=name=>JSON.parse(fs.readFileSync(file(name)))
const save=(name,obj)=>fs.writeFileSync(file(name),JSON.stringify(obj,null,2))
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const baseline=read('baseline'), project=read('edited.grasp'), avoidance=read('avoid')
const summary=[]
for(const shot of project.shots){
  const take=baseline.find(t=>t.name===shot.name)
  const test=avoidance.find(s=>s.name===shot.name)
  const scene=await loadScene('Evidence/PropRecastVerified/'+take.name+'.director')
  const liveIds=[take.rows[0].body.id]
  const events=read('edited.frames').find(s=>s.name===shot.name).events
  const sample=tick=>{
    const {body,actors}=structuredClone(take.rows[tick])
    delete body.grips
    for(const edit of shot.edits){
      const actor=actors.find(a=>a.id===edit.actor)
      Object.assign(actor.hands[edit.side],edit.hand)
    }
    return {actors,bodies:[body]}
  }
  function render(config){
    const timeline=createTimeline({length:take.rows.length,fps:take.fps,sample,interval:7,
      systems:{scene:sceneSystem({scene,liveIds}),grasp:createSystem(config)}})
    try {
      const all=take.rows.map((_,i)=>timeline.at(i))
      assert.deepEqual(all.flatMap(f=>f.events.filter(e=>e.type.startsWith('grasp.'))),events)
      for(const i of [30,23,24,0,51,31]) assert.deepEqual(timeline.at(i),all[i])
      return all.map(f=>f.channels.grasp.freeHandTargets)
    }finally{timeline.dispose()}
  }
  const first=render({})
  const cfg={freeHandOffsets:test.track}
  const preview=render(cfg)
  assert.equal(preview.flat().length,test.track.length)
  assert.ok(test.rows.every(r=>r.preview===0))
  assert.ok(test.rows.every(r=>r.previewObject.every((n,k)=>n<=r.originalObject[k])))
  assert.equal(hash(render({})),hash(first))
  assert.equal(hash(render(cfg)),hash(preview))
  shot.config=cfg
  summary.push({name:shot.name,originalHash:hash(first),previewHash:hash(preview),events,
    editedKeys:preview.flat().length,peakMm:test.peakMm,originalCrossings:test.rows.filter(r=>r.original).length,
    previewCrossings:test.rows.filter(r=>r.preview).length,objectCrossings:test.rows.filter(r=>r.previewObject.some(Boolean)).length})
  console.log(shot.name,summary.at(-1))
}
save('avoid.grasp',project)
save('timeline',summary)
