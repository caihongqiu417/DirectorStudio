import {compile,type World} from '../sdk/index.js'
import {proposeTerrainRoutes,type TerrainIntent,type RouteResult} from '../sdk/landform/index.js'

export type RoadQuery={world:World,intent:TerrainIntent}
export type RoadAnswer={routes:RouteResult}|{error:string}
const worker=self as unknown as {onmessage:(e:MessageEvent<RoadQuery>)=>void,postMessage:(a:RoadAnswer)=>void}
worker.onmessage=({data})=>{
  try{worker.postMessage({routes:proposeTerrainRoutes(compile(data.world),data.intent)})}
  catch(e){worker.postMessage({error:e instanceof Error?e.message:String(e)})}
}
