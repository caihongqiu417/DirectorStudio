import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {exportPack,readPack,createRuntime,emptyProject} from '../sdk/index.js'
import {unzipSync,zipSync,strToU8,strFromU8} from 'fflate'

const wasm=await readFile(new URL('../public/runtime.wasm',import.meta.url))
const p=JSON.parse(await readFile(new URL('../examples/02-linked.skillproject',import.meta.url),'utf8'))
test('技能包可独立还原技能组、动作和角色，外部可信 WASM 可采样',async()=>{
  const bytes=await exportPack(p,wasm)
  const {project,manifest,hasChecksums}=await readPack(bytes,wasm)
  assert.ok(hasChecksums)
  assert.deepEqual(project,p)
  assert.deepEqual(manifest.skills,p.skills.map(({id,name}:{id:string,name:string})=>({id,name})))
  const runtime=await createRuntime(wasm)
  assert.ok(runtime.sample(project.skills[0],project.actors,4,{x:-3,y:1,z:0},p.aim).contacts.length>0)
})
test('拒绝错包、目录外文件、工程改写与内核错版，历史包可读',async()=>{
  await assert.rejects(()=>exportPack(emptyProject(),wasm))
  const pack=await exportPack(p,wasm)
  await assert.rejects(()=>readPack(pack,new Uint8Array(8)),/内核/)
  const files=unzipSync(pack),m=JSON.parse(strFromU8(files['manifest.json']))
  await assert.rejects(()=>readPack(zipSync({...files,'extra.json':strToU8('{}')})),/目录/)
  await assert.rejects(()=>readPack(zipSync({...files,'project.json':strToU8('{}')})),/清单/)
  delete m.sha256
  files['manifest.json']=strToU8(JSON.stringify(m))
  assert.equal((await readPack(zipSync(files))).hasChecksums,false)
  m.skills[0].id='other'
  files['manifest.json']=strToU8(JSON.stringify(m))
  await assert.rejects(()=>readPack(zipSync(files)),/编号/)
})
