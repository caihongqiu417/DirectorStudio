/** 本地复测管道。每条消息为小端长度 + UTF-8 JSON + 紧排 RGBA 平面。
 * 输入按 id / depth / normal / 模型输出排列，返回统计、处理结果及每像素原因。
 * 不经网络，不接收成景参考图，不读模型文件。 */
import {createHistory,labels,type Options,type Sample} from './history.js'
import type {SurfaceFrame} from '../../sdk/preview.js'
import {once} from 'node:events'

const it=process.stdin[Symbol.asyncIterator]()
let rest:Buffer=Buffer.alloc(0)
async function take(n:number,eof=false){
  const bytes=Buffer.allocUnsafe(n)
  let i=0
  while(i<n){
    if(!rest.length){
      const chunk=await it.next()
      if(chunk.done){
        if(!i&&eof)return Buffer.alloc(0)
        throw Error('输入帧不完整')
      }
      rest=chunk.value
    }
    const used=rest.copy(bytes,i,0,n-i)
    i+=used
    rest=rest.subarray(used)
  }
  return bytes
}
type Request=Omit<SurfaceFrame,'id'|'depth'|'normal'> & {
  revision:number,seconds:number,sample:Sample,options:Options
}
let history:ReturnType<typeof createHistory>|undefined
while(true){
  const header=await take(4,true)
  if(!header.length)break
  const {sample,options,...f}:Request=JSON.parse((await take(header.readUInt32LE())).toString())
  history??=createHistory(options)
  const n=f.width*f.height*4
  const id=await take(n),depth=await take(n),normal=await take(n),input=await take(n)
  const start=performance.now()
  const {rgba,mask,reset}=history.push({...f,id,depth,normal},input,sample)
  const ms=performance.now()-start
  const count=labels.map(()=>0)
  for(const reason of mask)count[reason]++
  const counts=Object.fromEntries(labels.map((key,i)=>[key,count[i]]))
  const info=Buffer.from(JSON.stringify({reset,ms,reasons:counts}))
  header.writeUInt32LE(info.length)
  for(const buf of [header,info,rgba,mask])if(!process.stdout.write(buf))await once(process.stdout,'drain')
}
