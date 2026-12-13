import R from '@dimforge/rapier3d-compat'
import {build} from '../../rigid/world.mjs'
import {createSystem as scene} from '../../scene/index.mjs'
import {createSystem as actors} from '../../actors/index.mjs'
import {createSystem as grasp} from '../../grasp/index.mjs'
import {createSystem as cloth} from '../../cloth/index.mjs'
import {createContacts} from '../../cloth/self/index.mjs'
import {createCoupling} from '../../cloth/couple/index.mjs'
import {createSystem as environment} from '../../environment/index.mjs'
import {createTake} from '../take.mjs'
import {bake,forViewport} from './bake.mjs'
import {inspectIntervals} from '../project/intervals.mjs'
import {inspectSkin} from '../project/motionfit/inspect.mjs'

const ready=R.init()
const factories={scene,actors,grasp,rigid:cfg=>build(R,cfg),environment,
  cloth:cfg=>cloth(cfg,{createContacts,createCoupling})}
onmessage=async({data})=>{
  try{
    await ready
    if(R.version()!=='0.21.0')throw Error('物理依赖版本不一致')
    const result=bake(createTake(forViewport(data),factories),progress=>postMessage({progress}),data)
    await inspectIntervals(data,result)
    await inspectSkin(data,result)
    postMessage({result})
  }catch(e){postMessage({error:e.message})}
}
