import type {Project} from '../files.js'
import {type Session} from '../../sdk/index.js'
import {assetPortal,parseManifest, plan, type Entry} from './core.js'
export * from './core.js'

/** Browser adapter. A failure releases the draft and leaves session and media untouched. */
export async function readPack(manifest:unknown,files:ReadonlyMap<string,Blob>){
  const doc=parseManifest(manifest)
  const missing=doc.items.filter(i=>!files.has(i.file))
  if(missing.length)throw Error('请补齐文件 · '+missing.map(i=>i.file).join('、'))
  const entries:Entry[]=[],media=new Map<string,Blob>()
  const stats=new Map<string,{count:number,bytes:number,triangles:number}>()
  for(const part of doc.items){
    const blob=files.get(part.file)!
    if(blob.size!==part.bytes)throw Error(part.file+' 大小与清单不符，请重新获取。')
    const fingerprint=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())
    const hex=Array.from(new Uint8Array(fingerprint),b=>b.toString(16).padStart(2,'0')).join('')
    if(hex!==part.sha256)
      throw Error(part.file+' 与清单不符，请重新获取。')
    // Keep the renderer and its browser-only image loader out of validation and planning.
    const {assetFrom}=await import('../files.js')
    const sources=part.textures.map(k=>doc.materials[k])
    const source=[part.author,part.source,...sources.map(s=>s.source)].join(' · ')
    const d=await assetFrom(blob,part.name,source)
    try{
      const measured=[d.width,d.asset.height,d.depth]
      if(measured.some((n,i)=>Math.abs(n-part.size[i])>.001))throw Error(part.name+' 的米制尺寸与清单不一致。')
      const tags=[...new Set([part.key,...part.tags,...sources.flatMap(s=>s.authors)])]
      const portal=assetPortal(part)
      const asset={...d.asset,tags,license:part.license,...(portal?{portal}:{})}
      entries.push({part,asset})
      media.set(asset.hash,d.blob)
      const s=stats.get(part.pack)??{count:0,bytes:0,triangles:0}
      s.bytes+=blob.size
      s.triangles+=part.triangles
      s.count++
      stats.set(part.pack,s)
    }finally{d.release()}
  }
  return {entries,media,stats:Object.fromEntries(stats)}
}
export type Pack=Awaited<ReturnType<typeof readPack>>

export function previewPack(session:Session,media:Project['media'],pack:Pack,base=session.revision){
  if(session.preview)throw Error('请先处理当前预览。')
  if(base!==session.revision)throw Error('工程已变化，请重新预览。')
  const {ops,entries,reused}=plan(session.world,pack.entries)
  if(!ops.length)return {entries,reused}
  const next=new Map(media)
  for(const op of ops)if(op.op==='asset'){
    const blob=pack.media.get(op.asset.hash)
    if(!blob)throw Error('缺少附件 '+op.asset.name)
    next.set(op.asset.hash,blob)
  }
  const proposal=session.propose(ops,'导入 '+ops.length+' 件部件',base)
  return {entries,reused,proposal,media:next}
}
