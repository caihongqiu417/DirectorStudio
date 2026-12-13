import {sweepPreview} from './pose.mjs'
import {readPack,bytesOf,sha} from '../pack.mjs'
import {zipSync} from 'fflate'

export {sweepPreview}

export async function proposedBytes(input,{source,edits}){
  const pack=await readPack(input)
  if(pack.signature!==source)throw Error('实测后导演工程已改变')
  const doc=sweepPreview(pack.doc,edits)
  const files={...pack.parts,'project.director':bytesOf(doc)}
  delete files['package.sha256']
  const lines=[]
  for(const [name,bytes] of Object.entries(files))lines.push(await sha(bytes)+'  '+name+'\n')
  files['package.sha256']=new TextEncoder().encode(lines.join(''))
  const result=zipSync(files,{level:4,mtime:new Date(2000,0,1)})
  const opened=await readPack(result)
  for(const [name,digest] of pack.hashes)
    if(name!=='project.director'&&opened.hashes.get(name)!==digest)throw Error('附件校验失败')
  return result
}
