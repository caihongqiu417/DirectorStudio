// Add one explicit field to project.director. Attachments and the native
// trajectory stay intact. Only a canonical export can be restored this way.
import {bytesOf,sha,readPack,copyArchive} from '../pack.mjs'
const schema='cine/linked-arm@1'
const manifest='package.sha256'
const assert=(ok,message)=>{if(!ok)throw Error(message)}
const limit=2*1024**2

export async function embedTrack(copy,track){
  const base=await readPack(copy)
  assert(!Object.hasOwn(base.doc,'cineArm'),'不能重复写入手臂轨道')
  assert(track instanceof Uint8Array&&track.length<=limit,'手臂轨道应小于或等于 2 MiB')
  const clip=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(track))
  const cineArm={schema,manifest:await sha(base.parts[manifest]),sha:await sha(track),clip}
  const linked=await copyArchive(base,{...base.doc,cineArm})
  await splitTrack(await readPack(linked))
  return linked
}

export async function splitTrack(pkg){
  const {cineArm:entry,...doc}=pkg.doc
  const clip=entry?.clip
  assert(entry?.schema===schema&&clip?.schema==='cine/arm-track@1'&&
    Object.keys(entry).join(',')==='schema,manifest,sha,clip'&&Object.keys(pkg.doc).at(-1)==='cineArm',
    '无法读取该版本的手臂轨道')
  const track=bytesOf(clip)
  assert(track.length<=limit&&await sha(track)===entry.sha&&
    await sha(bytesOf(pkg.doc))===pkg.hashes.get('project.director'),'手臂轨道或工程格式已变化')
  const copy=await copyArchive(pkg,doc)
  assert(await sha(copy)===clip.copy&&await sha((await readPack(copy)).parts[manifest])===entry.manifest,
    '手臂轨道与导演作品不一致')
  return {copy,track,trackHash:entry.sha}
}
