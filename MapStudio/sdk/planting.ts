import {bounds,clamp} from './geometry.js'
import type {Item} from './library.js'
import {plantDefaults,type XZ} from './model.js'

/** Initial sampling scale in metres. Bake it into the authored layer once.
 * Re-evaluating it on every edit would reshuffle the surviving plants.
 * Limit both grid dimensions together, including thin brush strokes. */
export function planting(area:XZ[],plants:Item[],abundance:number=plantDefaults.abundance,clump:number=plantDefaults.clump){
  const {width,depth}=bounds(area)
  const height=Math.min(...plants.map(i=>Math.max(i.height,i.radius*2)))
  const spacing=clamp(.45*height,.05,50)
  const preferred=Math.max(.6*height,spacing,Math.sqrt(100/4000))
  let cell=preferred
  // Each step increases spacing for the whole layer, never truncates one edge.
  while(Math.ceil(width/cell)*Math.ceil(depth/cell)>49000)cell*=1.1
  const density=clamp(100/(cell*cell),.001,4000)
  return {kind:'scatter' as const,area,assets:[...new Set(plants.map(i=>i.id))],
    grove:{abundance,clump},density,spacing,minScale:.72,maxScale:1.26}
}
