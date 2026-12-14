import {build} from '../../../rigid/world.mjs'
import {createSystem as scene} from '../../../scene/index.mjs'
import {createSystem as actors} from '../../../actors/index.mjs'
import {createSystem as grasp} from '../../../grasp/index.mjs'
import {createSystem as cloth} from '../../../cloth/index.mjs'
import {createContacts} from '../../../cloth/self/index.mjs'
import {createCoupling} from '../../../cloth/couple/index.mjs'
import {createSystem as environment} from '../../../environment/index.mjs'
import {createTake} from '../../take.mjs'
import {bake,forViewport} from '../../studio/bake.mjs'
import {inspectIntervals} from '../intervals.mjs'
import {inspectSkin} from '../motionfit/inspect.mjs'
import {surfaceLanding,minimum} from './surface.mjs'
import {landingReceipt} from '../browser.mjs'
import {track} from '../model.mjs'
import {describePerformance} from '../performance/overlay.mjs'
import {review as reviewAngle} from '../angle/preview.mjs'

// Keep the editable project serializable. Recreate the convex collider and
// inertia in each worker, including after a reload or a backwards seek.
export function stageSystems(R,factories={}){
  return {scene,actors,grasp,rigid:cfg=>build(R,cfg),environment,
    cloth:cfg=>cloth(cfg,{createContacts,createCoupling}),...factories}
}
export function bakeStage(take,R,factories={},report){
  const base=stageSystems(R,factories)
  const mode=take.native?.active?.landing
  if(!mode)return bake(createTake(forViewport(take),base),report,take)
  const cfg=take.systems.rigid
  if(mode!=='convex@1'||cfg?.hz!==480||cfg.releaseBody!==take.native.id||cfg.firstFree!==take.native.active.start)
    throw Error('外形落地的版本、物件或松手时刻不符')
  const info={mode,source:take.native.signature,start:cfg.firstFree,id:cfg.releaseBody,first:null,lowest:null}
  const {project,overrides,points,floorY,id}=surfaceLanding(take,R,{hull:'exact',hz:cfg.hz,
    onStep({tick,step,steps,impulse,gapMm}){
      if(impulse>0&&!info.first)info.first={tick,step,steps,gapMm}
      if(!info.lowest||gapMm<info.lowest.gapMm)info.lowest={tick,step,steps,gapMm}
    }})
  const cache=bake(createTake(forViewport(project),{...base,...overrides}),report,project)
  const {first,lowest}=info
  const landed=cache.frames.find(f=>f.flags[14])
  if(!lowest||first?.tick!==landed?.tick)throw Error('落地标记与求解记录不一致')
  const mm=m=>Math.abs(m)<.005?'约 0':m.toFixed(2)
  for(const f of cache.frames.slice(cfg.firstFree)){
    const pose=f.meshPoses.find(p=>p.id===id)
    const height=minimum(points,pose.position,pose.rotation,floorY)
    f.details.push('帧末最低点 '+mm(height)+' 毫米')
    if(f.tick===first?.tick)
      f.details.push('首次冲量步末 '+mm(first.gapMm)+' 毫米（'+first.step+'/'+first.steps+'）')
    if(f.tick===lowest.tick&&lowest.gapMm<-.005)
      f.details.push('步内最低 '+mm(lowest.gapMm)+' 毫米')
  }
  cache.landing=info
  return cache
}

export async function renderStage(take,R,report){
  const cache=bakeStage(take,R,{},report)
  if(take.native?.active)cache.nativeReceipt=await landingReceipt(take,track(take,cache))
  describePerformance(take,cache)
  reviewAngle(take,cache)
  await inspectIntervals(take,cache)
  await inspectSkin(take,cache)
  return cache
}
