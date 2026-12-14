// Offline, private fixtures only. Also emit negative samples for the native reader.
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import R from '@dimforge/rapier3d-compat'
import {fromPackage,saveLinkedPackage,savePackage,saveArmTrack} from '../browser.mjs'
import {copyArchive,readPack,sha,bytesOf} from '../pack.mjs'
import {renderStage} from '../landing/runtime.mjs'
import {splitTrack,embedTrack} from './archive.mjs'

const [lib,inputs,output]=process.argv.slice(2)
await mkdir(output,{recursive:true})
const dir=await mkdtemp(join(resolve(output),'sample-'))
console.log(dir)
const write=(name,data)=>writeFile(join(dir,name),data,{flag:'wx'})
const load=async(path,name)=>JSON.parse(await readFile(join(path,name),'utf8'))
const cases=await load(lib,'report.json'),library=[],log=[]
await R.init()
for(const {i} of cases)library.push(await load(lib,i+'.original.take.json'))
for(const {i,copy,track} of cases){
  const source=await load(inputs,i+'.take.json')
  const cache=await renderStage(source,R)
  const bytes=await saveLinkedPackage(source,cache)
  const linked=await readPack(bytes)
  const split=await splitTrack(linked)
  assert.equal(await sha(split.copy),copy)
  assert.equal(split.trackHash,track)
  const {source:again,validate}=await fromPackage(bytes,'test.directorpack',library)
  const view=await renderStage(again,R)
  validate(view)
  assert.throws(()=>validate({...view,performance:null}),/手臂预览/)
  const missing=structuredClone(view)
  missing.frames[view.performance.release].actors=[]
  assert.throws(()=>validate(missing),/手臂预览/)
  await assert.rejects(saveLinkedPackage(again,missing),/手臂预览/)
  assert.deepEqual(view.performance,cache.performance)
  assert.equal(await sha(await saveLinkedPackage(again,view)),linked.signature)
  assert.equal(await sha(await savePackage(again,view)),copy)
  assert.equal(await sha(await saveArmTrack(again,view)),track)
  await write(i+'.directorpack',bytes)
  await assert.rejects(embedTrack(bytes,split.track),/重复/)
  await assert.rejects(saveLinkedPackage(source,{...cache,nativeReceipt:null}),/缓存/)
  await assert.rejects(fromPackage(bytes,'test.directorpack',[]))
  const invalid=[]
  for(const [name,edit] of Object.entries({
    base:d=>{d.title+=' *'},
    hash:d=>{d.cineArm.sha='0'.repeat(64)},
    manifest:d=>{d.cineArm.manifest='0'.repeat(64)},
    actor:d=>{d.cineArm.clip.actor+='-other'},
    tick:d=>{d.cineArm.clip.frames[0].tick++},
    order:d=>{d.cineArm.clip.frames.find(f=>f.fingers.active).fingers.joints[0].id='2.2'},
    axis:d=>{d.cineArm.clip.frames.find(f=>f.armActive).arm.shoulderRotation.w=9},
    drift:d=>{d.cineArm.clip.frames.find(f=>f.fingers.active).fingers.joints.at(-1).raw.x*=-1}
  })){
    const doc=structuredClone(linked.doc)
    edit(doc)
    if(name!=='hash')doc.cineArm.sha=await sha(bytesOf(doc.cineArm.clip))
    const bad=await copyArchive(linked,doc)
    await assert.rejects(fromPackage(bad,'bad.directorpack',library))
    await write(i+'-'+name+'.directorpack',bad)
    invalid.push(name)
  }
  log.push({i,copy,track,manifest:linked.doc.cineArm.manifest,linked:linked.signature,invalid})
}
await write('report.json',JSON.stringify(log,null,2))
console.log(log)
