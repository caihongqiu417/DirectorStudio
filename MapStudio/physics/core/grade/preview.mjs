import {createTake} from '../../index.mjs'
import {fitWalking} from './index.mjs'
export {corridorSample} from './corridor.mjs'

// Convert an already bound walk into a separate joint-only comparison. A new
// placement must rebuild the contact track on the source before calling again.
export function walkingPreview(source,id,{revision,sample}){
  if(!revision||source.metadata?.sceneBase!==revision)throw Error('请使用镜头对应版本的地形')
  const config=source.systems?.actors,track=config?.tracks?.[id]
  if(!track)throw Error('此演员缺少关节和支撑轨')
  const timeline=createTake(source)
  const rows=[]
  try{
    for(let i=0;i<timeline.length;i++){
      const f=timeline.at(i),actor=f.actors.find(o=>o.id===id)
      const state=f.channels.actors.find(o=>o.id===id)
      if(!actor||!state||actor.hands||f.channels.grasp?.owners?.some(o=>o.actorId===id))
        throw Error('请选连续的独立步行动作')
      rows.push({joints:actor.joints,contacts:state.contacts})
    }
  }finally{timeline.dispose()}
  const settings={floor:config.floor,rig:{...config.rig,...track.rig},fps:source.fps}
  const fit=fitWalking(rows,{...settings,sample})
  const take=(label,series)=>({format:'cine/take@1',fps:source.fps,title:source.title+' · '+label,
    metadata:{description:'单独对照步态。重新走位请从含完整场景的源镜头计算。',sceneBase:revision,settings},
    frames:series.map(({joints})=>({actors:[{id,joints}]}))})
  return {before:take('平底',rows),after:take('坡面',fit)}
}
