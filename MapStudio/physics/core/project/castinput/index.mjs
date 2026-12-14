import {zipSync} from 'fflate'
import {sha,readPack,bytesOf} from '../pack.mjs'
const need=(x,message)=>{if(!x)throw Error(message)}
const text=new TextDecoder('utf-8',{fatal:true})
const extensions={glb:'Models',bvh:'Motions',castglb:'Models'}
function media(doc){
  const paths=new Set()
  function visit(s){
    if(typeof s==='string'){
      const key=/^(glb|bvh|castglb):([a-f0-9]{64})$/.exec(s)
      if(key)paths.add(extensions[key[1]]+'/'+key[2]+(key[1]==='bvh'?'.bvh':'.glb'))
      else if(/^(glb|bvh|castglb):/.test(s))throw Error('资源编号不完整')
      else if(/^(Media|LookMedia|FaceCapture|Environments|Motions|Models)[/\\]/i.test(s)){
        need(/^(?:Media\/[a-f0-9]{64}\.wav|LookMedia\/[a-f0-9]{64}\.(img|jpg|jpeg|png|cube)|FaceCapture\/[a-f0-9]{64}\.csv|Environments\/[a-f0-9]{64}\.hdr|Models\/[a-f0-9]{64}\.glb|Motions\/[a-f0-9]{64}\.bvh)$/.test(s),'资源不是相对摘要路径')
        paths.add(s)
      }
    }else if(s&&typeof s==='object')for(const child of Object.values(s))visit(child)
  }
  visit(doc)
  return [...paths].sort()
}

export function handover(doc){
  need(doc.actors?.length===2&&doc.handoffs?.length===1&&Number.isSafeInteger(doc.duration)&&
    doc.duration>1&&Number.isSafeInteger(doc.fps)&&doc.fps>0,'仅支持双人单次交接')
  const cue=doc.handoffs[0],n=doc.duration
  const first=cue.carryStart??0,cut=cue.frame,end=cue.carryEnd===-1?n:cue.carryEnd
  need([first,cut,end].every(Number.isSafeInteger)&&first>=0&&first<cut&&cut<end&&end<=n&&
    !cue.missOnPurpose&&!cue.holdTrack,'持有区间无效或已有交接修正')
  need(cue.giver!==cue.receiver&&['giver','receiver'].every(k=>doc.actors.some(a=>a.id===cue[k])&&
    ['Left','Right'].includes(cue[k+'Hand']))&&doc.props.filter(p=>p.id===cue.prop).length===1,'演员、手别或道具不完整')
  return {first,cut,end,frames:n,fps:doc.fps,giver:cue.giver,receiver:cue.receiver}
}

// Keep the original JSON byte-for-byte, including unrecognised authored fields.
// Resolve only content-addressed dependencies supplied by the caller.
export async function prepare(source,resolve){
  need(source instanceof Uint8Array&&source.length<=32*1024**2,'工程超过导入容量')
  const raw=Uint8Array.from(source),doc=JSON.parse(text.decode(raw))
  const timing=handover(doc)
  const paths=media(doc)
  need(paths.length<=512,'附件数量超出限制')
  const files={'project.director':raw}
  let total=raw.length
  for(const name of paths){
    const result=await resolve(name)
    need(result instanceof Uint8Array&&result.length>0&&result.length<=128*1024**2,'缺失或过大的附件 '+name)
    total+=result.length
    need(total<=250*1024**2,'附件总容量过大')
    files[name]=Uint8Array.from(result)
    need(name.split('/')[1].startsWith(await sha(files[name])+'.'),'附件内容与编号不匹配')
  }
  const lines=[]
  for(const [k,v] of Object.entries(files))lines.push((await sha(v))+'  '+k+'\n')
  files['package.sha256']=new TextEncoder().encode(lines.join(''))
  const data=zipSync(files,{level:4,mtime:new Date(2000,0,1)})
  const pack=await readPack(data)
  const info={source:await sha(raw),copy:pack.signature,paths,timing}
  const token=await sha(bytesOf(info))
  let live=true
  return {info:structuredClone(info),token,cancel(){live=false},
    async commit(current,choice){
      need(live&&choice?.confirm===true&&choice.token===token&&current instanceof Uint8Array,'请确认当前导入预览')
      const digest=await sha(Uint8Array.from(current))
      need(live&&info.source===digest,'原作已改变或预览已取消')
      live=false
      return data.slice()
    }}
}
