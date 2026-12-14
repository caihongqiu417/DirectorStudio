import R from '@dimforge/rapier3d-compat'
import {renderStage} from '../project/landing/runtime.mjs'

const ready=R.init()
onmessage=async({data})=>{
  try{
    await ready
    if(R.version()!=='0.21.0')throw Error('物理依赖版本不一致')
    const result=await renderStage(data,R,progress=>postMessage({progress}))
    postMessage({result})
  }catch(e){postMessage({error:e.message})}
}
