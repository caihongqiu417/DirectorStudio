import {join} from 'node:path'
import {homedir} from 'node:os'
import {mkdtemp,readFile,writeFile,mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import R from '@dimforge/rapier3d-compat'
import {createTake} from '../../../index.mjs'
import {choices,choose} from '../model.mjs'
import {readPack} from '../pack.mjs'
import {savePackage} from '../browser.mjs'
import {bake} from '../../studio/bake.mjs'
import {surfaceLanding,minimum} from './surface.mjs'

await R.init()
const root=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const [origin=join(root,'intervals-DWUOFM'),original=join(root,'review09')]=process.argv.slice(2)
const dest=join(root,'landing')
await mkdir(dest,{recursive:true})
const out=await mkdtemp(join(dest,'trial-'))
console.log(out)
const get=async file=>JSON.parse(await readFile(file,'utf8'))
const put=(name,value)=>writeFile(join(out,name),value instanceof Uint8Array?value:JSON.stringify(value),{flag:'wx'})
const report=[]
for(const item of await get(join(origin,'report.json'))){
  if(item.i===undefined)continue
  const key=String(item.i)
  const old=await readPack(await readFile(join(original,key+'-avoid.directorpack')))
  assert.equal(old.signature,item.copy)
  assert.equal(old.doc.stage.set,'Studio')
  assert.equal(old.doc.stageCues.length,0)
  const raw=await get(join(origin,key+'.original.take.json'))
  const take=choose(raw,choices(raw)[item.choice])
  const release=take.systems.rigid.firstFree
  const baseline=bake(createTake(take),undefined,take)
  const results={}
  for(const [label,options] of Object.entries({box:{hull:false},h240:{},h480:{hz:480},h960:{hz:960},
      exact240:{hull:'exact'},exact480:{hull:'exact',hz:480},exact960:{hull:'exact',hz:960}})){
    const samples=[]
    const {project,overrides,points,floorY,id}=surfaceLanding(take,R,{...options,onStep:r=>samples.push(r)})
    const timeline=createTake(project,overrides)
    const cache=bake(timeline,undefined,project)
    const bytes=await savePackage(project,cache)
    const pack=await readPack(bytes)
    const prop=d=>d.props.find(p=>p.id===id)
    if(label==='box')assert.equal(pack.signature,old.signature)
    const same=structuredClone(pack.doc)
    const held=d=>prop(d).motion.filter(k=>k.frame<release)
    assert.deepEqual(held(same),held(old.doc))
    prop(same).motion=prop(old.doc).motion
    assert.deepEqual(same,old.doc)
    assert.deepEqual(cache.frames.slice(0,release),baseline.frames.slice(0,release))
    assert.deepEqual(cache.frames.map(f=>f.actors),baseline.frames.map(f=>f.actors))
    const frames=cache.frames.map(f=>{
      const p=f.meshPoses.find(b=>b.id===id)
      return {tick:f.tick,...p,gapMm:minimum(points,p.position,p.rotation,floorY),event:f.flags[14]}
    })
    const hits=samples.filter(s=>s.impulse>0)
    const closest=seq=>seq.reduce((a,b)=>a.gapMm<b.gapMm?a:b)
    const hit=hits[0]
    assert.ok(hit)
    const impact=cache.frames.find(f=>f.flags[14])
    assert.equal(impact.tick,hit.tick)
    const meta={id,release,fps:project.fps,hash:pack.signature,floorY,hull:options.hull!==false,
      hz:project.systems.rigid.hz,first:hit,min:closest(samples),end:frames.slice(-5).map(p=>p.gapMm)}
    const stem=key+'-'+label
    await put(stem+'.json',{...meta,samples,frames})
    await put(stem+'.directorpack',bytes)
    results[label]=meta
    console.log(stem,hit.tick,hit.step,'first',hit.gapMm.toFixed(3),'min',meta.min.gapMm.toFixed(3),'end',meta.end.map(g=>g.toFixed(2)).join(' '))
  }
  report.push({key,results})
}
await put('report.json',report)
