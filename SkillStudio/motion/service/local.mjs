// Node 22.16+ with tsx. The browser entry point stays free of fs and process.
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {loadEngine} from '../../public/models/sprongmotion.js'
import {createMotionService,sprongProvider} from './index.ts'

async function read(relative) {
  const data=await readFile(new URL('../../public/'+relative,import.meta.url))
  return data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)
}

export function createLocalMotionService(){
  let engine
  const provider=sprongProvider(async input=>{
    if(!engine){
      const [wasm,model]=await Promise.all(['wasm','bin'].map(ext=>read('models/sprongmotion.'+ext)))
      const hash=data=>createHash('sha256').update(new Uint8Array(data)).digest('hex')
      if(hash(wasm)!=='27f94f3ea9779a73fa2fd72fd028a49d6064cafb20ccf1266af9bf3195179676'||
         hash(model)!=='68fbd311a0d7d75f60508b35254171583c85880e7e124140457b57ac84c5de9d'){
        throw Error('离线动作模型校验失败。')
      }
      engine=await loadEngine(wasm,model)
    }
    return engine(input)
  })
  return createMotionService({provider,read})
}
