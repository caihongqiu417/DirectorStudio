// 离线回归。仅在 MAP_DIST 写出可继续编辑的副本、真实逐帧输入、表面测量和摘要。
import assert from 'node:assert/strict'
import { readFileSync,writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { cpus } from 'node:os'
import { blank,populate,preview,sample,settings } from '../takes.mjs'
import { createSystem } from '../index.mjs'
import { reviewFolder } from '../record.mjs'
import { skinActor,measureSkin,glovePin } from './index.mjs'

const dir=reviewFolder()
function save(name,obj,compact=false) {
  writeFileSync(join(dir,name+'.json'),JSON.stringify(obj,null,compact?0:2))
}
function read(name) { return JSON.parse(readFileSync(join(dir,name+'.json'),'utf8')) }
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')

function bake(name,shot,fps) {
  const config=settings(shot),frames=[],reports=[],times=[],track=name+'-'+shot.type
  const rope=config.items.find(b=>b.kind==='rope')
  const pins=shot.gloveClearance==null?[]:rope.pins.map(p=>{
    const hand=p.joint
    p.joint=hand+'GlovePin'
    return {hand,...p}
  })
  const solver=createSystem(config),groups={},limited=[]
  const material=(key,tick,r)=>{
    const g=groups[key]??={minM:Infinity,minClearanceM:Infinity,maxM:-Infinity,hits:[],inside:[],maxFaces:0}
    if (r.minDistance<g.minM) Object.assign(g,{minM:r.minDistance,firstMinFrame:tick})
    g.minClearanceM=Math.min(g.minClearanceM,r.minClearance)
    g.maxM=Math.max(g.maxM,r.minDistance)
    if (r.intersectingFaces) g.hits.push(tick)
    if (r.insideFaces) g.inside.push(tick)
    if (r.intersectingFaces>g.maxFaces) Object.assign(g,{maxFaces:r.intersectingFaces,peakFrame:tick})
  }
  for (let i=0;i<shot.frames;i++) {
    const frame=sample(shot,i,fps)
    for (const {actor,hand,joint} of pins) {
      const a=frame.actors.find(v=>v.id===actor)
      a.joints[joint]=glovePin(a,hand,rope.radius,shot.gloveClearance)
    }
    const {items,substeps,limited:cap}=solver.step(frame).channels.cloth
    if (cap) limited.push(i)
    const start=performance.now()
    const actors=frame.actors.map(actor=>{
      const mesh=skinActor(actor)
      return {actor:actor.id,items:items.map(item=>measureSkin(mesh,item))}
    })
    times.push(performance.now()-start)
    for (const a of actors) for (const m of a.items) {
      const key=a.actor+'/'+m.id
      material(key,i,m)
      for (const [k,r] of Object.entries(m.materials)) material(key+'/'+k,i,r)
      if (pins.length && shot.gloveClearance===.0001 && shot.reach===.812)
        assert.equal(m.insideFaces,0,'intrusion at '+i)
    }
    reports.push({tick:i,actors})
    frames.push({frame,substeps,items:items.map(({vertices,id,metrics})=>({vertices,id,metrics}))})
  }
  const summary={fps,frames:frames.length,limited,
    meanMs:times.reduce((a,b)=>a+b)/times.length,p95Ms:times.slice().sort((a,b)=>a-b)[Math.ceil(times.length*.95)-1],
    sha256:digest(reports),groups}
  save(track+'-track',{fps,shot,config,frames},true)
  save(track+'-surface',reports,true)
  save(track+'-summary',summary)
  console.log(track,summary.meanMs,summary.p95Ms,summary.sha256)
  for (const [k,r] of Object.entries(groups)) if (k.split('/').length===2 || r.hits.length) {
    console.log(k,r.minM,r.minClearanceM,r.hits.length,r.maxFaces,r.peakFrame)
  }
  if (rope) {
    const r=frames[70]?.items[0]?.metrics
    console.log('F70',r?.restLength,r?.endDistance,r?.strain)
  }
}

save('device',{cpu:cpus()[0].model,node:process.version,flags:process.execArgv})
if (!process.argv[2]) {
  const empty=blank(),original=populate(empty)
  save('empty',empty)
  save('original',original)
  const draft=preview(original,{shot:0,key:'sweep',value:.135})
  draft.shots[1].gloveClearance=.0001
  save('preview',draft)
  assert.deepEqual(original,populate(blank()))
  save('edited',read('preview'))
  save('alternate',preview(draft,{shot:1,key:'reach',value:.765}))
}
for (const name of (process.argv[2]?[process.argv[2]]:['original','edited','alternate'])) {
  if (!/^[a-z0-9_-]+$/i.test(name)) throw new Error('use a project basename')
  const {shots,fps}=read(name)
  for (const shot of shots) {
    assert.ok(['panel','line'].includes(shot.type))
    if (name==='alternate' && shot.type==='panel') continue
    if (process.argv[3] && shot.type!==process.argv[3]) continue
    bake(name,shot,fps)
  }
}
