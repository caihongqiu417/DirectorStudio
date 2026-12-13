import type {ImageMatch,ImageBox} from '../sdk/index.js'
import type {Workspace} from './workspace.js'
import {renderCatalogViews} from '../renderer/thumbnail.js'

type Indexed=ImageMatch & {sha256:string}
type Custom={id:string,files:string[]}
type Credit={kind:string,id:string,sha256:Record<string,string>}
let installed:Promise<Map<string,string>>|undefined
async function credits(){
  const r=await fetch('./data/credits.json',{redirect:'error'})
  if(!r.ok)throw Error('暂时无法核对素材版本。')
  const rows:Credit[]=await r.json()
  return new Map(rows.filter(c=>c.kind==='models').map(c=>[c.id,c.sha256['models/'+c.id+'.glb']]))
}

/** Local image lookup has no project writes or planner dependency. Batch
 * private views separately and discard them after the request. The native
 * encoder caches only a bounded number of vectors, by content instead of ID. */
export async function lookup(w:Workspace,image:string,signal:AbortSignal,boxes?:ImageBox[]){
  const library=w.items, custom=w.doc.assets
  const hashes=await (installed??=credits().catch(e=>{installed=undefined;throw e}))
  const combined=Array.from({length:boxes?.length??1},()=>new Map<string,ImageMatch>())
  let skipped=0
  // 8 x 4 x 512 KiB + editor's 960px image fits the same-origin request limit.
  for(let offset=0;offset<Math.max(custom.length,1);offset+=8){
    const entries:Custom[]=[]
    for(const {id} of custom.slice(offset,offset+8)){
      signal.throwIfAborted()
      try{entries.push({id,files:await renderCatalogViews(w.view,w.files,id)})}
      catch{skipped++}
    }
    const res=await fetch('/api/search',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({image,boxes,custom:entries}),signal,redirect:'error',cache:'no-store'})
    const data=await res.json()
    if(!res.ok)throw Error(data.error)
    const matches:Indexed[][]=data.matches
    if(matches.length!==combined.length)throw Error('图片中的位置与结果对不上，请重新选择图片。')
    matches.forEach((group,i)=>{
      for(const {id,variant,score,sha256} of group){
        const item=library.get(id)
        if(!item||variant>=(item.variants?.length??1))continue
        if(item.source==='project'?!entries.some(c=>c.id===id):hashes.get(id)!==sha256)continue
        combined[i].set(JSON.stringify([id,variant]),{id,variant,score})
      }
    })
  }
  if(skipped)w.notice(skipped+' 件自有模型暂时无法比对。')
  const rows=combined.map(group=>[...group.values()].sort((a,b)=>b.score-a.score))
  if(rows.some(r=>!r.length))throw Error('没有可比对的素材，请检查本机图片索引。')
  return rows
}
