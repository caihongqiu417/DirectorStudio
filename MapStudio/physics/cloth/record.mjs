import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createSystem } from './index.mjs'
import { blank,populate,preview,sample,settings } from './takes.mjs'
import { sub,norm } from './contact.mjs'

export const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')

export function reviewFolder() {
  const dir=process.env.MAP_DIST
  assert(dir,'set MAP_DIST to the review output directory')
  mkdirSync(dir,{recursive:true})
  return dir
}

function summarize(conf,frames) {
  const result={}
  for (let j=0;j<conf.items.length;j++) {
    const {id,vertices}=conf.items[j], hits={},touching={},max={}
    function peak(key,v,k) {
      if (!(key in max) || max[key].value<v) max[key]={value:v,tick:k}
    }
    for (const {frame:{tick},items} of frames) {
      const {metrics:r,vertices:x}=items[j]
      for (const key of ['penetration','maxStretch','maxCompression','pinError','peakEdgeForce']) peak(key,r[key],tick)
      for (const c of r.hits) (hits[c]??=[]).push(tick)
      for (const c of r.touching) (touching[c]??=[]).push(tick)
      for (let i=0;i<vertices.length;i++) {
        const d=norm(sub(x[i],vertices[i]))
        peak('displacement',d,tick)
        if (tick===frames.length-1) peak('finalDisplacement',d,tick)
      }
    }
    const worst=frames[max.penetration.tick].items[j].metrics.worst
    result[id]={max,worst,hits,touching}
    if (conf.items[j].kind==='rope') {
      result[id].samples=[0,40,70,85,115,145,frames.length-1].filter(i=>i<frames.length)
        .map(i=>({tick:i,...frames[i].items[j].metrics}))
    }
  }
  return result
}

export function capture(shot,fps,coarse=false) {
  const config=settings(shot)
  if (coarse) {
    config.hz=240
    config.iterations=shot.type==='line' ? 8 : 4
  }
  const system=createSystem(config), frames=[], costs=[]
  let checkpoint
  const mark=Math.floor(shot.frames*0.39)
  for (let tick=0;tick<shot.frames;tick++) {
    const frame=sample(shot,tick,fps)
    if (tick===mark) checkpoint=JSON.parse(JSON.stringify(system.snapshot()))
    const start=performance.now()
    const {items,substeps,limited}=system.step(frame).channels.cloth
    costs.push(performance.now()-start)
    assert(!limited,'step budget at '+tick)
    frames.push({frame,items:items.map(({id,vertices,metrics})=>({id,vertices,metrics})),substeps})
  }
  // 跨实例、经 JSON 序列化恢复，比较整个后段而非单帧。
  const other=createSystem(config)
  other.restore(checkpoint)
  for (let k=mark;k<frames.length;k++) {
    const {frame,items}=frames[k]
    const out=other.step(frame).channels.cloth.items
    assert.deepEqual(out.map(({id,vertices,metrics})=>({id,vertices,metrics})),items)
  }
  const timing={meanMs:costs.reduce((a,b)=>a+b)/costs.length,p95Ms:costs.sort((a,b)=>a-b)[Math.floor(0.95*costs.length)]}
  const summary={digest:digest(frames),frames:shot.frames,replayFrom:mark,timing,items:summarize(config,frames)}
  return {fps,shot,config,frames,summary}
}

function main() {
  const dir=reviewFolder(), summary={}
  function save(name,value) {
    writeFileSync(join(dir,name+'.json'),JSON.stringify(value,null,name.includes('track')?0:2))
  }
  function bake(name,doc) {
    assert(Number.isFinite(doc.fps) && doc.fps>0,'invalid fps')
    for (const shot of doc.shots) {
      assert(['panel','line'].includes(shot.type),'invalid shot type')
      assert(Number.isInteger(shot.frames) && shot.frames>0,'invalid frame count')
      const label=name+'-'+shot.type
      const result=capture(shot,doc.fps,name==='coarse')
      save(label+'-track',result)
      summary[label]=result.summary
      console.log(label,result.summary.digest.slice(0,12),result.summary.timing)
    }
  }
  // 传文件名时只烘焙所给副本，不重建示例。
  if (process.argv[2]) {
    bake('custom',JSON.parse(readFileSync(process.argv[2],'utf8')))
  } else {
    const empty=blank(), original=populate(empty)
    save('empty',empty); save('original',original)
    bake('coarse',original); bake('original',original)
    const history=[structuredClone(original)]
    const edits=[{shot:0,key:'sweep',value:0.135},{shot:1,key:'reach',value:0.765}]
    const candidate=edits.reduce(preview,original)
    save('edits',edits); save('preview',candidate)
    bake('preview',candidate)
    assert.deepEqual(history[0],original)
    // 此确认只用于自动化样本。实际宿主在预览获确认之后才提交自己的工程。
    const edited=structuredClone(candidate)
    save('edited',edited)
    const undo=history.pop()
    save('undo',undo)
    bake('undo',undo)
    for (const {type} of undo.shots) {
      assert.equal(summary['original-'+type].digest,summary['undo-'+type].digest)
      assert.notEqual(summary['original-'+type].digest,summary['preview-'+type].digest)
    }
  }
  save(process.argv[2]?'custom-summary':'summary',summary)
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) main()
