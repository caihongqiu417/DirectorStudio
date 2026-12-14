import R from '@dimforge/rapier3d-compat'
import {renderStage,stageSystems} from '../project/landing/runtime.mjs'
import {tryKnee} from '../grade/knee/index.mjs'
import {tryStep} from '../grade/step/index.mjs'
import {tryStepFit} from '../grade/stepfit/index.mjs'
import {createTake} from '../take.mjs'
import {forViewport,recorder} from './bake.mjs'
import {previewGuard} from '../grade/guardui/worker.mjs'

const ready=R.init()
onmessage=async({data})=>{
  try{
    await ready
    if(R.version()!=='0.21.0')throw Error('物理依赖版本不一致')
    if(data.request?.action==='portguard'){
      postMessage(await previewGuard(data.project,data.request,R,msg=>postMessage(msg)))
      return
    }
    const start=performance.now()
    // Keep the frames from each physical trial in this worker. Only the
    // winner is returned, so no fourth simulation is required for playback.
    const recordings=new WeakMap()
    const solve=data.request?.action==='stepfit'?tryStepFit:data.request?.action==='step'?tryStep:tryKnee
    const trial=data.request?solve(data.project,data.request,t=>createTake(forViewport(t),stageSystems(R)),
      (pass,tick)=>postMessage({phase:pass,progress:tick+1}),(take,frame)=>{
        if(!recordings.has(take))recordings.set(take,recorder(take,take.fps))
        recordings.get(take).append(frame)
      }):null
    if(trial&&!trial.project){postMessage({unchanged:trial.note});return}
    const result=trial?recordings.get(trial.project).result():
      await renderStage(data.project,R,progress=>postMessage({progress}))
    if(trial)result.ms=performance.now()-start
    postMessage({result,trial})
  }catch(e){postMessage({error:e.message})}
}
