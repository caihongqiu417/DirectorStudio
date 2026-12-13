import {strFromU8} from 'fflate'
import {AssemblyBook,compileAssembly} from '../sdk/assembly-query.js'
import {changes,readWorld,walker,type Compiled,type World} from '../sdk/index.js'
import type {Project} from './files.js'
import openings from './openings.json'

/** Preserve the author's exact archive members. The public workbench can
 * edit the world around a recipe, but does not rewrite a recipe by guessing
 * from group names. A specialist editor may own more opaque members. */
export type Extensions=Map<string,Uint8Array>
const member='assemblies.json'
export function projectExtensions(files:Record<string,Uint8Array>){
  const layers:Extensions=new Map()
  for(const [key,value] of Object.entries(files)){
    if(key==='world.json'||key.startsWith('media/')||key.endsWith('/'))continue
    if(key.split('/').some(p=>!p||p==='.'||p==='..'||p==='__proto__'||/[\\:\x00-\x1f]/.test(p)))
      throw Error('工程附件路径无效。')
    if(key===member&&value.byteLength>16*1024*1024)throw Error('拼造型配方超过 16 MiB。')
    layers.set(key,value)
  }
  return layers
}
export function assemblyBytes(layers?:Extensions){return layers?.get(member)}

/** An ID only has meaning in its own world. Reopening another edition of
 * this world should show actual edits, even if only a sidecar changed. */
export function projectChanges(before:World,prior:Extensions|undefined,next:Project){
  const diff=changes(before,next.world)
  if(before.id!==next.world.id){
    diff.added=next.world.nodes.map(n=>n.id)
    diff.removed=before.nodes.map(n=>n.id)
    diff.modified=[]
  }
  const keys=new Set([...prior?.keys()??[],...next.extensions?.keys()??[]])
  for(const key of keys){
    const a=prior?.get(key),b=next.extensions?.get(key)
    if(a&&b&&a.byteLength===b.byteLength&&a.every((byte,i)=>b[i]===byte))continue
    const field=key==='navigation.json'?'navigation':key===member?'assembly':'attachments'
    if(!diff.fields.includes(field))diff.fields.push(field)
  }
  return diff
}

const prepared=new WeakMap<World,{bytes:Uint8Array,radius:number,site:Compiled}>()
/** Fail before a draft can be approved if it would detach a recipe from
 * its parts. Use authored intervals for interactive walking in this view. */
export function assemblyView(world:World,bytes?:Uint8Array,radius:number=walker.radius){
  if(!bytes)return
  const last=prepared.get(world)
  if(last?.bytes===bytes&&last.radius===radius)return last.site
  try{
    const book=new AssemblyBook(world,JSON.parse(strFromU8(bytes)))
    const site={...compileAssembly(book,radius),world}
    prepared.set(world,{bytes,radius,site})
    return site
  }catch(e){
    throw Error('无法保留这组拼装。请用拼造型工具调整组合里的零件。'+(e instanceof Error?e.message:''))
  }
}

/** A legacy pack may have no clearance metadata. Only restore measurements
 * for exact media digests already verified by openProject. This candidate
 * goes through the same open/compare/approve boundary as the original. */
export function openingPreview(project:Project){
  let count=0
  const assets=project.world.assets.map(a=>{
    if(a.portal||!a.bounds||!project.media.has(a.hash)||!Object.hasOwn(openings,a.hash))return a
    const portal=openings[a.hash as keyof typeof openings]
    if(portal.width>=a.bounds.width||a.bounds.low!==0)return a
    count++
    return {...a,portal}
  })
  if(!count)return {project,count}
  return {project:{...project,world:readWorld({...project.world,assets})},count}
}
