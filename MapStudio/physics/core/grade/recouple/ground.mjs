import {stride} from './pose.mjs'
import {floorLoop} from './substep.mjs'

// Accumulate only measured corrections. Hold each complete support interval
// at a single elevation, then rebuild the knees before rerunning physics.
export function onGrade(source,plan,options,feedback=[]){
  let lifts=[],take
  const passes=[]
  for(let i=0;i<4;i++){
    take=stride(source,plan,options,feedback,lifts)
    const {heights,...state}=floorLoop(take)
    passes.push(state)
    if(state.worst>=0)return {take,passes}
    lifts=heights.map((v,t)=>({Left:v.Left+(lifts[t]?.Left??0),Right:v.Right+(lifts[t]?.Right??0)}))
    if(lifts.some(h=>Math.max(h.Left,h.Right)>8))throw Error('足底帧间修正超过 8 毫米')
  }
  throw Error('脚掌帧间地形检查未通过')
}
