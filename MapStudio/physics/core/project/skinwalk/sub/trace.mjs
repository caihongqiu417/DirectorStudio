// Observe the stock solver in this process. Replay is valid only when ALL
// recorded actor-contact summaries and poses equal the saved reference trial.
import {registerHooks} from 'node:module'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
const [src,fit,archive,...extra]=process.argv.slice(2)
const selection=extra.filter(s=>s.startsWith('--only=')).map(s=>s.slice(7))
const distances=extra.filter(s=>!s.startsWith('--only=')).map(s=>Number(s))
if(distances.some(d=>!Number.isFinite(d)||d<=0||d>100))throw Error('Prediction must be in (0,100] mm')
if(!archive)throw Error('node trace.mjs <source takes> <bound pieces> <trial directory>')
const outRoot=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project/skinwalk/sub')
await mkdir(outRoot,{recursive:true})
const out=await mkdtemp(join(outRoot,'trace-'))
console.log(out)
const target=new URL('../../../../rigid/world.mjs',import.meta.url).href
const needle='collect(world,colliders,body,skip,contacts,k,steps)'
const tap=registerHooks({load(url,context,next){
  const result=next(url,context)
  if(url!==target)return result
  const original=String(result.source)
  assert.equal(original.split(needle).length,2)
  return {...result,source:original.replace(needle,needle+'\n      globalThis.__traceAfterSolve?.(tick,k,steps,contacts,id=>stateOf(body(id)))')}
}})
const {createTake}=await import('../../../../index.mjs')
const {choose,choices}=await import('../../model.mjs')
const {bindParts,pieceContact}=await import('../../motionfit/system.mjs')
const {contactPose}=await import('../../contact/model.mjs')
const {readPack}=await import('../../pack.mjs')
tap.deregister()
const read=async(dir,name)=>JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))
for(const {path} of await read(archive,'report')){
  const m=/^(\d+)-([0-9.,]+)$/.exec(path)
  assert.ok(m)
  const [,index,settings]=m
  if(selection.length&&!selection.includes(settings))continue
  const [margin,hz,z]=settings.split(',').map(Number)
  if(distances.length&&(z||margin))continue
  const parts=await read(fit,'walk-'+index)
  const packet=await readPack(await readFile(join(src,index+'-on.directorpack')))
  assert.equal(parts.sampleSHA256,packet.signature)
  const original=await read(src,index+'.original.take')
  for(const distance of [null,...distances]){
  const take=bindParts(choose(original,{...choices(original)[0],value:[0,0,z??0]}),parts,{margin:margin/1000,hz})
  if(distance!=null)take.systems.rigid.prediction=distance/1000
  const shape=new Map(take.metadata.surfaceDrive.shapes.map(s=>[s.id,s.joint]))
  const ref=await read(archive,path)
  const id=take.native.id
  const frames=[],hits=[],subframes=[],prev=new Map()
  globalThis.__traceAfterSolve=(tick,step,steps,contacts,state)=>{
    if(step===1)prev.clear()
    const impulses=[]
    for(const [key,c] of contacts){
      const piece=c.a===id?c.b:c.b===id?c.a:null
      if(!shape.has(piece))continue
      const increment=c.impulse-(prev.get(key)??0)
      prev.set(key,c.impulse)
      if(increment>0)impulses.push({joint:shape.get(piece),impulse:increment})
    }
    subframes.push({...contactPose(take,{tick,bodies:[{id,...state(id)}]}),step,steps,impulses})
  }
  const timeline=createTake(take)
  try{
    for(let tick=0;tick<timeline.length;tick++){
      const frame=timeline.at(tick)
      const contacts=pieceContact(take,frame)
      if(contacts.length)hits.push({tick,contacts})
      frames.push(contactPose(take,frame))
    }
  }finally{timeline.dispose();delete globalThis.__traceAfterSolve}
  if(distance==null){
    assert.deepEqual(frames,ref.frames)
    assert.deepEqual(hits,ref.hits)
    if(ref.subframes)assert.deepEqual(subframes.map(({impulses,...s})=>s),ref.subframes)
  }
  assert.equal(subframes.length,timeline.length*Math.ceil(hz/take.fps-1e-9))
  const positive=hits.flatMap(h=>h.contacts).reduce((v,c)=>v+c.impulse,0)
  const measured=subframes.flatMap(s=>s.impulses).reduce((v,c)=>v+c.impulse,0)
  assert.ok(Math.abs(positive-measured)<1e-8)
  const tag=path+(distance==null?'':'-p'+distance)
  const predictionMm=(take.systems.rigid.prediction??.02)*1000
  await writeFile(join(out,tag+'.json'),JSON.stringify({frames,hits,subframes,predictionMm}),{flag:'wx'})
  console.log(tag,predictionMm,frames.length,subframes.length,measured.toFixed(6))
  }
}
