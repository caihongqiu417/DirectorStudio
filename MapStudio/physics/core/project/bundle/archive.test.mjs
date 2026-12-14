import assert from 'node:assert/strict'
import {test} from 'node:test'
import {zipSync} from 'fflate'
import {bytesOf,copyArchive,readPack,sha} from '../pack.mjs'
import {embedTrack,splitTrack} from './archive.mjs'
import {fromPackage} from '../browser.mjs'

async function fixture(){
  const doc={title:'新工程',stage:{},fps:24,duration:48,actors:[],props:[],dialogue:[],shots:[]}
  const file=bytesOf(doc)
  const lines=new TextEncoder().encode(await sha(file)+'  project.director\n')
  const root=await readPack(zipSync({'project.director':file,'package.sha256':lines}))
  const copy=await copyArchive(root,doc)
  const track=bytesOf({schema:'cine/arm-track@1',copy:await sha(copy),frames:[]})
  const bytes=await embedTrack(copy,track)
  return {copy,track,bytes,pkg:await readPack(bytes)}
}

test('联动包装保留作品和配套轨道的全部字节，不能重复写入',async()=>{
  const {copy,track,bytes,pkg}=await fixture()
  const result=await splitTrack(pkg)
  assert.deepEqual(result.copy,copy)
  assert.deepEqual(result.track,track)
  assert.equal(result.trackHash,await sha(track))
  await assert.rejects(embedTrack(bytes,track),/重复/)
  await assert.rejects(embedTrack(copy,new Uint8Array(2*1024**2+1)),/MiB/)
})

test('清单校验通过后仍要校验原版、手臂轨道和版本',async()=>{
  const {pkg}=await fixture()
  for(const change of [
    d=>{d.cineArm.clip.frames.push({tick:1})},
    d=>{d.title+=' *'},
    d=>{d.cineArm.manifest='0'.repeat(64)},
    d=>{d.cineArm.schema+='-incompatible'},
    d=>{d.cineArm=null}
  ]){
    const doc=structuredClone(pkg.doc)
    change(doc)
    const modified=await readPack(await copyArchive(pkg,doc))
    await assert.rejects(splitTrack(modified),/轨道/)
  }
})

test('没有实采记录时不把联动作品当成已确认镜头',async()=>{
  const {bytes}=await fixture()
  await assert.rejects(fromPackage(bytes,'new.directorpack',[]),/采样/)
})
