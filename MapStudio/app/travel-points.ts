import {navigationSchema,type NavigationData} from '../sdk/network.js'

type SavedStops={data:NavigationData,pair:[string,string],error?:never}|{error:string,data?:never,pair?:never}

/** A published map can carry the same independent navigation file as the SDK.
 * Read only. Keep unknown and malformed archive members intact on save.
 * The first and last declared marker are the initial pair, not new stable IDs. */
export function readRouteFile(bytes:Uint8Array|undefined,worldId:string):SavedStops|undefined{
  if(!bytes)return
  if(bytes.byteLength>16*1024*1024)return {error:'随图路线太大，仍可点图试走。'}
  try{
    const data=navigationSchema.parse(JSON.parse(new TextDecoder().decode(bytes)))
    if(data.worldId!==worldId)return {error:'随图路线属于另一张地图，仍可点图试走。'}
    if(data.markers.length<2)return
    return {data,pair:[data.markers[0].id,data.markers.at(-1)!.id]}
  }catch{
    return {error:'读不到随图路线，仍可点图试走。'}
  }
}
