import {compile,walker,type Compiled} from '../compiler.js'
import {compileLandform} from '../landform/bridge.js'
import {AssemblyBook,compileAssembly} from '../assembly-query.js'
import type {World,XZ} from '../model.js'
import type {Op} from '../session.js'

export function requireThat(ok:unknown,message:string):asserts ok {
  if(!ok) throw Error(message)
}
const attachments=new WeakMap<Compiled,string>()
export function miniSite(world:World, manifest?:unknown):Compiled {
  const source=manifest===undefined ? compile(world) : compileAssembly(new AssemblyBook(world,manifest),0)
  const site=compileLandform({...source,world})
  if(manifest!==undefined)attachments.set(site,JSON.stringify(manifest))
  return site
}

export const contact=.002 // metres, same support tolerance as arrange
export type Plan={base:World,ops:Op[],ids:string[],label:string,notes:string[],assembly?:string}
export function plan(site:Compiled,ops:Op[],ids:string[],label:string,notes:string[]=[]):Plan{
  return {base:site.world,ops,ids,label,notes,assembly:attachments.get(site)}
}
export function floorAt(site:Compiled,p:XZ,height:number){
  return site.ground.floor(p,height,contact)
}
/** With only an XZ hit, default to the first walkable layer within a step
 * of the terrain. Do not jump from under a bridge to the deck above. */
export function groundLevel(site:Compiled,p:XZ){
  const ground=site.ground.height(p)
  return {ground,floor:site.ground.floor(p,ground,walker.step)}
}
