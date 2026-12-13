import {randomUUID} from 'node:crypto'
import {projectSchema,emptyProject} from '../dist/server/document.js'

/** Projects received from an editor stay in ephemeral memory, never replace local storage. */
export function hostSessions(local){
  const active=new Map()
  return async function handle(path,req,reply){
    for(const [k,v] of active)if(v.expires<Date.now())active.delete(k)
    const expires=Date.now()+3600000
    async function receive(){
      if(!req.headers['content-type']?.startsWith('application/json'))throw Error('需要 JSON 类型的工程')
      const chunks=[];let size=0
      for await(const chunk of req){
        size+=chunk.length;if(size>8000000)throw Error('工程过大')
        chunks.push(chunk)
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/,''))
    }
    if(path==='/api/sessions'&&req.method==='POST'){
      if(active.size>=48)return reply({error:'创作会话数量已满'},429)
      const data=await receive()
      const project=projectSchema.parse(data&&Object.keys(data).length===0?emptyProject():data)
      const id=randomUUID()
      active.set(id,{expires,project,ready:false})
      return reply({id,url:local+'/?session='+id})
    }
    const id=path.slice('/api/sessions/'.length)
    const entry=active.get(id)
    if(!entry)return reply({error:'创作会话已过期，请重新从宿主打开。'},404)
    if(req.method==='GET'){
      entry.expires=expires
      return reply({ready:entry.ready,project:entry.project})
    }
    if(req.method==='POST'){
      const p=projectSchema.parse(await receive())
      if(entry.ready||active.get(id)!==entry)return reply({error:'宿主已收取过这个版本'},409)
      entry.project=p;entry.ready=true;entry.expires=expires
      return reply({ready:true})
    }
    if(req.method==='DELETE'){active.delete(id);return reply({closed:true})}
    return reply({},405)
  }
}
