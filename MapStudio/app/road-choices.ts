import type {RoadQuery,RoadAnswer} from './road-worker.js'
import type {Option} from './drafts.js'
import type {RouteResult,TerrainRoute} from '../sdk/landform/index.js'

/** Keep one proposal per actual solution. A badge may apply to several
 * nearly identical solutions, so show measured distances as well. */
export function roadOptions(result:RouteResult):Option[]{
  if(!result.candidates.length){
    const reason=result.issues[0]?.message??'这里没有找到能走的路。'
    const suggestion=result.adjustments[0]?.message
    throw Error(reason+(suggestion&&suggestion!==reason?' '+suggestion:'')+' 可以换一条线再试。')
  }
  return result.candidates.map((r:TerrainRoute)=>({
    label:r.label+' · '+r.lengthM.toFixed(1)+' 米',ops:r.ops,
    facts:[...(result.candidates.length===1?['全长 '+r.lengthM.toFixed(1)+' 米']:[]),
      '最陡 '+(100*r.maxGrade).toFixed(1)+'%','挖填 '+(r.earth.cutM3+r.earth.fillM3).toFixed(1)+' 立方米',
      '离笔迹最远 '+r.deviationM.toFixed(1)+' 米'],
    details:['路宽 '+r.widthM.toFixed(1)+' 米，已按步行规则检查往返。',...(result.candidates.length>1?r.badges:[])]
  }))
}

export function roadChoices(query:RoadQuery,signal:AbortSignal){
  signal.throwIfAborted()
  return new Promise<RouteResult>((resolve,reject)=>{
    const worker=new Worker(new URL('./road-worker.js',location.href),{type:'module'})
    const stop=()=>{signal.removeEventListener('abort',cancel);worker.terminate()}
    const cancel=()=>{stop();reject(signal.reason)}
    signal.addEventListener('abort',cancel,{once:true})
    worker.onerror=()=>{stop();reject(Error('路线计算暂时不可用。'))}
    worker.onmessage=({data}:MessageEvent<RoadAnswer>)=>{
      stop()
      if('routes' in data)resolve(data.routes)
      else reject(Error(data.error))
    }
    try{worker.postMessage(query)}catch(e){stop();reject(e)}
  }).then(roadOptions)
}
