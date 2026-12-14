// Pair the measured SDK rows with the captured native copy. Never approve a
// track simply because its package advertises a matching ID.
import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import R from '@dimforge/rapier3d-compat'
import {readPack,sha,bytesOf} from '../pack.mjs'
import {choices,choose} from '../model.mjs'
import {renderStage} from '../landing/runtime.mjs'
import {savePackage,saveArmTrack,saveLinkedPackage,fromPackage} from '../browser.mjs'
import {fromCapture} from './clip.mjs'

const [lib,audit]=process.argv.slice(2).map(s=>resolve(s))
const output=resolve(audit,'..')
const read=async(root,name)=>JSON.parse(await readFile(join(root,name+'.json'),'utf8'))
const {run,reference,prepared,clips}=await read(audit,'report')
for(const key of [run,reference,prepared])assert(/^[a-z]+-[\w-]+$/.test(key))
const retreat=reference.startsWith('world-')
const ref=join(output,retreat?'../retreat':'../anglecapture',reference),sample=join(output,prepared)
const dest=await mkdtemp(join(output,'library-'))
console.log(dest)
const write=(name,data)=>writeFile(join(dest,name),data,{flag:'wx'})
const report=[]
await R.init()
for(const entry of await read(lib,'report')){
  const {i}=entry
  const field=retreat?'retreatEase':'ease'
  const take=await read(lib,i+'.original.take')
  const r=await read(audit,String(i))
  const angle=retreat?r.copy:entry.angle
  assert(clips.some(c=>c.i===String(i)&&c.linked===r.linked&&c.copy===angle&&c.track===r.track))
  const bytes=await readFile(join(ref,i+'.directorpack'))
  const pack=await readPack(bytes)
  assert.equal(pack.signature,angle)
  const extra=retreat?await (await import('./withdraw.mjs')).withdraw({lib,ref,i,take,pack,R}):{}
  const measured=retreat?take.native.retreat:take.native.angle
  assert.equal(measured.copy,angle)
  assert.equal(r.copy,angle)
  assert(r.reverse===take.frames.length&&r.frames===r.reverse&&r.history===80&&r.propAndOtherHandsExact)
  const {states}=await read(ref,i+'.states')
  const clip=fromCapture(angle,pack.doc,states,measured.edit.cueId)
  assert.equal(await sha(bytesOf(clip)),r.track)
  assert.equal(await sha(await readFile(join(sample,i+'.combined.json'))),r.track)
  const rows=r.rows.filter(x=>r.changed.includes(x.tick))
  assert.deepEqual(rows.map(x=>x.tick),clip.frames.filter(f=>f.fingers.active).map(f=>f.tick))
  const intervals=await read(audit,i+'.ease.sweep')
  assert(intervals.length===clip.duration-1&&intervals.every((x,t)=>x.tick===t&&!x.rows.length))
  const sweep={schema:'cine/sweep@1',model:'linear-corresponding-vertices',copy:angle,fps:clip.fps,
    rows:clip.frames.map(({tick})=>({tick,pairs:0,handPairs:0,nextPairs:0,nextHandPairs:0,uncertain:0})),events:[]}
  const layer={track:r.track,clip,rows,sweep,evidence:await sha(bytesOf([rows,sweep]))}
  take.native[field]=layer
  const plain=await fromPackage(bytes,'plain.directorpack',[take])
  const control=choices(plain.source).find(c=>c.action==='performance')
  assert(control&&/缓缓/.test(control.label))
  const source=choose(plain.source,control)
  const cache=await renderStage(source,R)
  assert.equal(cache.intervals.issues,0)
  assert.equal(await sha(await savePackage(source,cache)),angle)
  assert.equal(await sha(await saveArmTrack(source,cache)),r.track)
  const linked=await saveLinkedPackage(source,cache)
  assert.equal(await sha(linked),r.linked)
  const opened=await fromPackage(linked,'linked.directorpack',[take])
  const result=await renderStage(opened.source,R)
  opened.validate(result)
  assert.deepEqual(result.frames,cache.frames)
  assert.equal(await sha(await saveLinkedPackage(opened.source,result)),r.linked)
  const damaged=structuredClone(result)
  damaged.frames[r.firstFree].actors=[]
  assert.throws(()=>opened.validate(damaged),/手臂/)
  const stale=structuredClone(take)
  stale.native[field]=retreat?take.native.ease:take.native.combined
  await assert.rejects(fromPackage(linked,'linked.directorpack',[stale]),/实采记录/)
  for(const kind of ['altered','swapped','stale']){
    const broken=await readFile(join(sample,i+'-'+kind+'.directorpack'))
    await assert.rejects(fromPackage(broken,'unknown.directorpack',[take]))
  }
  await write(i+'.original.take.json',bytesOf(take))
  if(retreat)await write(i+'.angle.directorpack',await readFile(join(lib,i+'.directorpack')))
  await write(i+'.directorpack',bytes)
  await write(i+'.linked.directorpack',linked)
  report.push({...entry,...extra,track:r.track,linked:r.linked,changed:r.changed,peaksMm:r.peaksMm})
  console.log(i,r.changed,r.peaksMm)
}
assert.equal(report.length,clips.length)
await write('report.json',bytesOf(report))
