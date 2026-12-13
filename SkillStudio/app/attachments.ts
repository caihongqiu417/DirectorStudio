import {loadMotion,type MotionPack} from '../motion/index.js'
import {actorChoices} from '../motion/index.js'
import type {Project} from '../sdk/document.js'

const cached=new Map<string,{data:string;pack:MotionPack}>()
export function motionIn(p:Project,source?:string){
  if(!source)return
  const attachment=p.motions?.find(f=>f.id===source)
  const slot=cached.get(source)
  return slot&&slot.data===attachment?.data?slot.pack:undefined
}
async function digest(bytes:ArrayBuffer){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
}
export async function importClip(file:File){
  if(file.size>4500000)throw Error('动作文件需小于 4.5 MB，请先精简模型和纹理。')
  const bytes=await file.arrayBuffer(),id=await digest(bytes)
  const array=new Uint8Array(bytes)
  let encoded=''
  for(let i=0;i<array.length;i+=24576)encoded+=btoa(String.fromCharCode(...array.subarray(i,i+24576)))
  const pack=await loadMotion(file.name,bytes)
  cached.set(id,{pack,data:encoded})
  return {attachment:{id,filename:file.name.slice(-180),data:encoded},pack}
}
export async function prepare(p:Project){
  for(const a of p.actors)if(!actorChoices.some(r=>r.id===a.rig))throw Error('请为角色 '+a.id+' 安装外形 '+a.rig)
  for(const a of p.motions??[]){
    if(motionIn(p,a.id))continue
    const bytes=Uint8Array.from(atob(a.data),c=>c.charCodeAt(0)).buffer
    if(await digest(bytes)!==a.id)throw Error('动作附件与原版不一致。')
    const pack=await loadMotion(a.filename,bytes)
    cached.set(a.id,{pack,data:a.data})
  }
  for(const s of p.skills)if(s.animation){
    const clip=motionIn(p,s.animation.source)?.clips[s.animation.index]
    if(!clip||s.animation.end>clip.duration+.0001)throw Error('工程中的动作区间无效。')
  }
  return p
}
