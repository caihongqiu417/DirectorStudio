import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {createProject,previewProject,writeProject,readProject,moduleIds} from './project.mjs'

const file=readFileSync(new URL('../showcase/Mountain.directorproject',import.meta.url))

test('empty project and full portable take round-trip, including a sliced buffer',()=>{
  assert.deepEqual(readProject(writeProject(createProject())),createProject())
  const data=Buffer.concat([Buffer.alloc(17),file,Buffer.alloc(8)])
  const p=readProject(data.subarray(17,-8))
  assert.deepEqual(Object.keys(p.modules).sort(),[...moduleIds].sort())
  assert.equal(JSON.parse(new TextDecoder().decode(p.timeline)).format,'cine/take@1')
  assert.deepEqual(Buffer.from(writeProject(p)),file)
})
test('previews and caller-owned files do not mutate confirmed bytes',()=>{
  const src=readProject(file)
  const bytes=Uint8Array.of(1,2)
  const edit=previewProject(src,{modules:{npc:null,physics:bytes},active:'physics'})
  bytes[1]=0
  edit.modules.map.fill(0)
  assert.equal(edit.modules.physics[1],2)
  assert.ok(!edit.modules.npc)
  assert.deepEqual(Buffer.from(writeProject(src)),file)
})
test('environment settings survive alongside four original files and a timeline',()=>{
  const old=readProject(file)
  const environment=new TextEncoder().encode(JSON.stringify({weather:'snow',rules:[]}))
  const candidate=previewProject(old,{environment})
  const encoded=writeProject(candidate)
  const opened=readProject(encoded)
  assert.deepEqual(opened.environment,environment)
  assert.deepEqual(opened.timeline,old.timeline)
  assert.deepEqual(opened.modules,old.modules)
  assert.ok(!old.environment)
  environment.fill(0)
  assert.notDeepEqual(candidate.environment,environment)
  const offset=Buffer.from(encoded).indexOf(opened.environment)
  assert.ok(offset>=12)
  encoded[offset]^=1
  assert.throws(()=>readProject(encoded),/environment/)
  assert.throws(()=>createProject({environment:new Uint8Array(65537)}))
})
test('reject bad length, version, file boundaries or checksum',()=>{
  const bad=Buffer.from(file)
  bad[bad.length-1]^=1
  assert.throws(()=>readProject(bad),/校验失败/)
  assert.throws(()=>readProject(file.subarray(0,-1)))
  assert.throws(()=>readProject(Buffer.concat([file,Buffer.alloc(1)])))
  assert.throws(()=>createProject({format:'unknown'}))
  assert.throws(()=>createProject({modules:{map:new Uint8Array()}}))
  assert.throws(()=>createProject({fps:NaN}))
})
