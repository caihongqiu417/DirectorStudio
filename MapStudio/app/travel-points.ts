import {navigationSchema,type NavigationData} from '../sdk/network.js'
import type {World} from '../sdk/model.js'

type SavedStops={data:NavigationData,pair:[string,string],error?:never}|{error:string,data?:never,pair?:never}

function decode(bytes:Uint8Array,worldId:string){
  if(bytes.byteLength>16*1024*1024)throw Error('随图路线太大')
  const data=navigationSchema.safeParse(parse(bytes))
  if(!data.success)throw Error('读不到随图路线')
  if(data.data.worldId!==worldId)throw Error('随图路线属于另一张地图')
  return data.data
}
function parse(bytes:Uint8Array):unknown{
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}
  catch{throw Error('读不到随图路线')}
}

/** A transient A/B probe may accompany an unmarked map. It must never
 * replace an authored network or cross a committed snapshot boundary.
 * Unlike the two-point picker, a publication can carry just one marker
 * or only regions. Failing to understand a saved network blocks export. */
export function exchangeNavigation(world:World,bytes?:Uint8Array,probe?:{world:World,data:NavigationData}){
  if(!bytes)return probe?.world===world?probe.data:undefined
  try{return decode(bytes,world.id)}
  catch(e){
    throw Error((e instanceof Error?e.message:'读不到随图路线')+'，无法完整导出。可先保存工程，再检查路线文件。')
  }
}

/** A published map can carry the same independent navigation file as the SDK.
 * Read only. Keep unknown and malformed archive members intact on save.
 * The first and last declared marker are the initial pair, not new stable IDs. */
export function readRouteFile(bytes:Uint8Array|undefined,worldId:string):SavedStops|undefined{
  if(!bytes)return
  try{
    const data=decode(bytes,worldId)
    if(data.markers.length<2)return
    return {data,pair:[data.markers[0].id,data.markers.at(-1)!.id]}
  }catch(e){
    return {error:(e instanceof Error?e.message:'读不到随图路线')+'，仍可点图试走。'}
  }
}
