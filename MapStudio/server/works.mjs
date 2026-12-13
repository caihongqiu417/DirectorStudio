import {readFile,realpath,stat} from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {pipeline} from 'node:stream/promises'

// A host publishes a read-only selection. Never expose the reports tree,
// accept caller paths, or mix the thumbnails into the SDK's scene schema.
export async function workShelf(directory){
  const root=await realpath(resolve(directory))
  async function locate(name){
    const path=await realpath(join(root,name))
    if(dirname(path)!==root)throw Error('作品必须保存在作品目录内。')
    const info=await stat(path)
    if(!info.isFile())throw Error('作品文件不存在。')
    return {path,size:info.size}
  }
  async function list(){
    const {path,size}=await locate('index.json')
    if(size>256*1024)throw Error('请缩短作品清单。')
    const rows=JSON.parse(await readFile(path,'utf8'))
    if(!Array.isArray(rows)||rows.length>128)throw Error('请检查作品清单。')
    const ids=new Set()
    return rows.map(({id,title,hint})=>{
      if(typeof id!=='string'||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)||ids.has(id)||
        typeof title!=='string'||!title.trim()||title.length>60||typeof hint!=='string'||hint.length>100)
        throw Error('请检查作品编号、名字和介绍。')
      ids.add(id)
      return {id,title,hint}
    })
  }
  async function send(name,res,head=false){
    const match=/^([a-z0-9][a-z0-9_-]{0,63})\.(jpg|zaojing)$/.exec(name)
    if(!match||!(await list()).some(x=>x.id===match[1]))return false
    const {path,size}=await locate(name)
    res.writeHead(200,{'Cache-Control':'no-store','Content-Length':size,
      'Content-Type':match[2]==='jpg'?'image/jpeg':'application/octet-stream'})
    if(head)res.end()
    else await pipeline(createReadStream(path),res)
    return true
  }
  return {list,send}
}
