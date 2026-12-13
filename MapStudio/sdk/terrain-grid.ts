import {clamp} from './geometry.js'

/** Regular X/Z samples within the editable square. Coordinates and pitch
 * are in metres. Both axes include the two boundary vertices [0, divisions].
 * Horizon-only geometry outside this square is a renderer concern. */
export function terrainGrid(span:number){
  const divisions=Math.ceil(clamp(span/.42,80,336))
  return {divisions,pitch:span/divisions,
    at:(index:number)=>span*(index/divisions-.5),
    index:(metres:number)=>(metres/span+.5)*divisions}
}
