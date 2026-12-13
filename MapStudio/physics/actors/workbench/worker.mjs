import {compile,shot,portable} from './model.mjs'
import {readBVH} from '../sampling/index.mjs'
import {exportBVH} from '../export/index.mjs'

let source,take
self.onmessage=({data:m})=>{
  try{
    if(m.op==='open'||m.op==='bvh'){
      let input=m.input
      if(m.op==='bvh'){
        const clip=readBVH(input,m.fps,m.scale)
        input={name:m.name,fps:m.fps,raw:clip.samples}
      }
      const candidate=shot(input)
      const solved=compile(candidate,candidate.edit)
      source=candidate
      take=solved
      self.postMessage({id:m.id,source,take})
    } else if(m.op==='preview'){
      take=compile(source,m.edit)
      self.postMessage({id:m.id,take})
    } else if(m.op==='deliver'){
      const result=m.bvh?exportBVH(take.solved,{fps:source.fps}):JSON.stringify(portable(source,take))
      self.postMessage({id:m.id,result})
    }
  }catch(error){self.postMessage({id:m.id,error:error.message})}
}
