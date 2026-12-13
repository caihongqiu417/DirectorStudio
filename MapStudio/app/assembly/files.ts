import {strFromU8,strToU8,unzipSync} from 'fflate'
import { AssemblyBook } from '../../sdk/assembly/index.js'
import { archive, openProject, referenced } from '../files.js'
import type { Media } from '../../renderer/library.js'

const member='assemblies.json'
export async function saveBook(book:AssemblyBook,media:Media){
  const {world,manifest}=book.save()
  const files:Record<string,Uint8Array>={
    'world.json':strToU8(JSON.stringify(world)),[member]:strToU8(JSON.stringify(manifest))
  }
  for(const [hash,blob] of referenced(world,media))files['media/'+hash]=new Uint8Array(await blob.arrayBuffer())
  return archive(files)
}
export async function readBook(file:File){
  const {world,media}=await openProject(file)
  let manifest:unknown
  if(!file.name.endsWith('.json')){
    const bytes=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:f=>{
      if(f.name!==member)return false
      if(f.originalSize>16*1024*1024)throw Error('拼造型配方超过 16 MiB。')
      return true
    }})[member]
    if(bytes)manifest=JSON.parse(strFromU8(bytes))
  }
  return {media,book:new AssemblyBook(world,manifest)}
}
