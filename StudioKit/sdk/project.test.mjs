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
