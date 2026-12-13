// Convert the authored shot into an independent portable timeline and exercise the optional layers.
import {createTake,createSession} from '../core/take.mjs'
import {createSystem} from './index.mjs'
import {createReadStream,readFileSync,openSync,writeSync,closeSync,writeFileSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const dir=process.env.MAP_DIST
if(!dir) throw Error('set MAP_DIST to the review directory')
const path=n=>join(dir,n)
const save=(name,doc)=>writeFileSync(path(name+'.json'),JSON.stringify(doc,null,2))
const original=JSON.parse(readFileSync(path('original.json'),'utf8'))
const frames=[]
for await(const line of createInterface({input:createReadStream(path('original.ndjson'))})) {
  const {frame:{actors,bodies}}=JSON.parse(line)
  frames.push({actors,bodies})
}
const env=structuredClone(original.system)
env.fields=true
env.transfer={media:[
  {id:'wet',sources:['ford'],targets:['loam','slab','rushes'],halfLife:5},
  {id:'mud',sources:['loam'],targets:['slab','rushes'],wash:['ford'],halfLife:16}
],receivers:[{id:'slab',bounds:[2.44,-1.2,3.2,1.5],y:0}]}
env.flex={elements:[
  {id:'frond',anchor:[-1.84,0,-.32],tip:[-1.84,.14,.04],frequency:2.1,damping:.37,radius:.033,curvature:1},
  {id:'pendant',anchor:[-.99,1.48,.36],tip:[-.99,.85,.36],frequency:1.15,damping:.25,radius:.046,curvature:.07}
]}
env.probes.push(...['Left','Right'].map(side=>({id:side+'Wrist',actor:original.cast[0].id,
  joint:side+'Hand',radius:.06,surfaces:[]})))
env.spray={seed:37,maxParticles:180,wind:[.14,0,.03]}
env.zones=[{id:'tread',center:[2.68,.02,.14],size:[.48,.04,.54],minLoad:320,
  onDelay:.1,offDelay:.12,rise:.08,fall:.21,travel:[0,.60,0]}]

function capture(project,name) {
  const timeline=createTake(project,{environment:createSystem})
  const file=name?openSync(path(name+'.ndjson'),'w'):null
  const hash=createHash('sha256')
  const stats={marks:{},sprayTypes:{},emitted:0,dropped:0,offset:{},maxResidual:0,undersampled:0,zone:[]}
  const repeat=new Map()
  try {
    for(let tick=0;tick<project.frames.length;tick++) {
      const {actors,bodies,dt,time,events,channels:{environment:e}}=timeline.at(tick)
      const line=JSON.stringify({frame:{tick,actors,bodies,dt,time},edges:events,...e})+'\n'
      hash.update(line)
      if(file!=null) writeSync(file,line)
      if([48,121,146,212].includes(tick)) repeat.set(tick,JSON.stringify(e))
      for(const m of e.transfer.deposits) stats.marks[m.medium]=(stats.marks[m.medium]??0)+1
      for(const p of e.spray.particles) stats.sprayTypes[p.type]=(stats.sprayTypes[p.type]??0)+1
      stats.emitted+=e.spray.emitted
      stats.dropped+=e.spray.dropped
      for(const item of e.flex.elements) {
        stats.offset[item.id]=Math.max(stats.offset[item.id]??0,item.offset)
        stats.maxResidual=Math.max(stats.maxResidual,item.residual)
        if(item.undersampled) stats.undersampled++
      }
      for(const event of events) if(event.zone) stats.zone.push([event.phase,tick])
    }
    for(const [tick,raw] of repeat) {
      if(JSON.stringify(timeline.at(tick).channels.environment)!==raw) throw Error('rewind mismatch at '+tick)
    }
  } finally {timeline.dispose(); if(file!=null) closeSync(file)}
  if(name) save(name,project)
  return {...stats,sha256:hash.digest('hex')}
}

const empty={format:'cine/take@1',fps:original.fps,frames:[],systems:{}}
const editor=createSession(empty)
const base=editor.propose({...empty,frames,props:original.props,systems:{environment:env}})
const direct=capture(base.project,'cross')
editor.approve(base.id)
const shifted=editor.project
for(const frame of shifted.frames)
  for(const v of Object.values(frame.actors[0].joints)) v[2]+=.98
const preview=editor.propose(shifted)
const aside=capture(preview.project,'aside')
editor.approve(preview.id)
const restore=editor.undo()
const back=capture(restore.project)
save('returned',restore.project)
assert.deepEqual(back,direct)
assert.deepEqual(editor.project,shifted)
const report={direct,aside,back,edits:['blank','propose cross','simulate accept','propose +0.98 m','simulate accept','preview undo']}
save('interactions',report)
console.log(report)
assert.ok(direct.marks.wet && direct.marks.mud && !aside.marks.wet && aside.marks.mud)
assert.ok(direct.emitted>aside.emitted && direct.dropped===0 && aside.dropped===0)
assert.ok(direct.offset.frond>.01 && direct.offset.pendant>.01 && aside.offset.frond<1e-6 && aside.offset.pendant<1e-6)
assert.ok(direct.zone.length===2 && !aside.zone.length)
