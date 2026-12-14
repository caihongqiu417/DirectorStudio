// Input is a locally approved player capture, never a registry from a downloaded package.
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {readPack,sha,bytesOf,copyArchive} from '../pack.mjs'
import {embedTrack,splitTrack} from '../bundle/archive.mjs'
import {fromCapture} from './clip.mjs'

const [source,output]=process.argv.slice(2).map(p=>resolve(p))
await mkdir(output,{recursive:true})
const root=await mkdtemp(join(output,'prepare-'))
console.log(root)
const write=(name,bytes)=>writeFile(join(root,name),bytes,{flag:'wx'})
const report=[]
for(const row of JSON.parse(await readFile(join(source,'verified.json'),'utf8'))){
  const i=row.label
  assert(/^\d+$/.test(i)&&row.reverse===row.duration&&row.states===row.reference)
  const pack=await readPack(await readFile(join(source,i+'.directorpack')))
  const raw=await readFile(join(source,i+'.states.json'))
  assert.equal(pack.signature,row.copy)
  assert.equal(await sha(raw),row.states)
  const {states}=JSON.parse(raw),{doc}=pack
  assert.equal(doc.handoffs.length,1)
  const clip=fromCapture(pack.signature,doc,states,doc.handoffs[0].id)
  const track=bytesOf(clip)
  const bytes=await embedTrack(pack.bytes,track)
  const extracted=await readPack(bytes)
  const {copy,trackHash}=await splitTrack(extracted)
  assert.equal(trackHash,await sha(track))
  assert.deepEqual(copy,pack.bytes)
  await write(i+'.directorpack',bytes)
  await write(i+'.combined.json',track)
  const marked=clip.frames.filter(f=>f.fingers.active).map(f=>f.tick)
  assert(marked.length&&marked[0]===clip.lastHeld+1&&!clip.frames.some(f=>f.armActive))
  const invalid=[]
  for(const [kind,change] of Object.entries({
    stale:d=>d.title+=' *',
    swapped:d=>d.cineArm.clip.side=clip.side==='Right'?'Left':'Right',
    altered:d=>d.cineArm.clip.frames[marked[0]].fingers.joints[0].rotation.x*=-1
  })){
    const test=structuredClone(extracted.doc)
    change(test)
    test.cineArm.sha=await sha(bytesOf(test.cineArm.clip))
    await write(i+'-'+kind+'.directorpack',await copyArchive(extracted,test))
    invalid.push(kind)
  }
  report.push({i,copy:row.copy,track:trackHash,manifest:extracted.doc.cineArm.manifest,linked:extracted.signature,
    states:row.states,actor:clip.actor,side:clip.side,marked,invalid})
  console.log(i,marked,extracted.signature)
}
assert(report.length)
await write('report.json',bytesOf(report))
