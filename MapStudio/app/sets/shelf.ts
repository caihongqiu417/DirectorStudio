import {makeId,type World} from '../../sdk/index.js'
import * as minisets from '../../sdk/minisets/index.js'
import {checkedMedia,digest,openProject,referenced,saveProject,type Project} from '../files.js'
import catalogue from '../../data/sets/index.json'
import type {Viewport} from '../../renderer/viewport.js'

/** The index is light enough to search as the player types. Large models
 * live in the second store and are verified again before every placement. */
export type Tile={key:string,title:string,cover:string,names:string[],saved:number}
const source='./data/sets/'
export const starters:Tile[]=catalogue.map(t=>({...t,saved:0,cover:source+t.key+'.webp'}))
const published=new Set(starters.map(t=>t.key))
export type Draft={project:Project,photos:string[],picked?:number}
export function groupTitle(group:string){
  return minisets.isMiniGroup(group)?group.slice('小组 · '.length,group.lastIndexOf(' #')):group
}
export function suggestTitle(world:World){
  const first=world.nodes.find(n=>!n.rest)??world.nodes[0]
  return first&&minisets.isMiniGroup(first.group)?groupTitle(first.group):first?.name??'我的搭配'
}
export async function draftSet(view:Viewport,project:Project,picked?:number):Promise<Draft>{
  if(project.extensions?.size)throw Error('这里还有工程专用的记录，请打开工程再选想带走的物件。')
  const world=minisets.readCard(project.world),media=referenced(world,project.media)
  const {setPhotos}=await import('../../renderer/set-photos.js')
  const photos=await setPhotos(view,world,media)
  return {project:{world,media},photos,picked}
}

const index='tiles',files='projects'
async function transact<T>(mode:IDBTransactionMode,run:(tiles:IDBObjectStore,files:IDBObjectStore)=>IDBRequest<T>){
  const db=await new Promise<IDBDatabase>((ok,no)=>{
    const req=indexedDB.open('zaojing-favorites',1)
    req.onupgradeneeded=()=>{req.result.createObjectStore(index);req.result.createObjectStore(files)}
    req.onsuccess=()=>ok(req.result)
    req.onerror=()=>no(req.error)
  })
  try{
    return await new Promise<T>((ok,no)=>{
      const tx=db.transaction([index,files],mode)
      tx.onabort=()=>no(tx.error??Error('本机收藏暂时不可用。'))
      try{
        const result=run(tx.objectStore(index),tx.objectStore(files))
        tx.oncomplete=()=>ok(result.result)
      }catch(e){tx.abort();no(e)}
    })
  }finally{db.close()}
}

export async function listSets():Promise<Tile[]>{
  const rows:Tile[]=await transact('readonly',tiles=>tiles.getAll())
  return rows.sort((a,b)=>b.saved-a.saved)
}
export function removeSet(key:string){
  return transact('readwrite',(tiles,files)=>{tiles.delete(key);return files.delete(key)})
}
export async function loadSet(key:string){
  if(published.has(key)){
    const fetchBytes=async(path:string)=>{
      const response=await fetch(source+path,{redirect:'error'})
      if(!response.ok)throw Error('搭配素材没有加载成功，请重试。')
      return response.arrayBuffer()
    }
    const bytes=await fetchBytes(key+'.json')
    if(!(await digest(bytes)).startsWith(key))throw Error('搭配与目录不一致，请刷新页面再试。')
    const world=minisets.readCard(JSON.parse(new TextDecoder().decode(bytes)))
    const media=new Map<string,Blob>()
    for(const asset of world.assets)if(!media.has(asset.hash))
      media.set(asset.hash,await checkedMedia(asset,await fetchBytes(asset.hash+'.glb')))
    return {world,media}
  }
  const file:File=await transact('readonly',(_,files)=>files.get(key))
  if(!file)throw Error('找不到这份搭配，请重新打开收藏。')
  const project=await openProject(file)
  if(project.extensions?.size)throw Error('这份搭配含有额外的工程记录，请先导出检查。')
  return {world:minisets.readCard(project.world),media:project.media}
}
export async function keepSet({project,photos}:Draft,title:string,side:number){
  const world=minisets.renameCard(project.world,title.trim())
  const tile:Tile={key:makeId('favorite'),title:world.title,names:world.nodes.map(n=>n.name),
    cover:photos[side],saved:Date.now()}
  const file=new File([await saveProject(world,project.media)],'favorite.zaojing')
  await transact('readwrite',(tiles,files)=>{tiles.add(tile,tile.key);return files.add(file,tile.key)})
  return tile
}

const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu,'')
/** Optional local suggestions, never an instruction to execute the match.
 * A name may be shared by several creations or be a part of a negation. */
export function matchingSets(tiles:Tile[],query:string,typing=false){
  const text=norm(query)
  if(!text)return typing?[]:tiles
  return tiles.filter(t=>[t.title,...t.names].some(name=>{
    const term=norm(name)
    return typing?term.length>=2&&text.includes(term):term.includes(text)
  })).sort((a,b)=>Number(text.includes(norm(b.title)))-Number(text.includes(norm(a.title))))
}
