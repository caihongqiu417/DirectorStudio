import {z} from 'zod'
import {pathSchema,type XZ} from './model.js'
import {curveHull} from './geometry.js'
import {kerbHalfWidth} from './streets.js'
import type {Instructions} from './instructions.js'

// Relative directions denote places, never exact coordinates from a drawing.
// The centre of a named half or quadrant is half-way to the corresponding rim.
const directions={北:[0,-1],东北:[1,-1],东:[1,0],东南:[1,1],南:[0,1],西南:[-1,1],西:[-1,0],西北:[-1,-1],中心:[0,0]} satisfies Record<string,XZ>
export const direction=z.enum(Object.keys(directions) as [keyof typeof directions,...(keyof typeof directions)[]])
export type Direction=z.infer<typeof direction>
export function bearingPoint(place:Direction,extent:number):XZ{
  const [x,z]=directions[place]
  return [x*extent,z*extent]
}

/** Named route points at a map edge need room for the *whole road*, including
 * the swept outside of a bend. Use one common scale per proposal so that two
 * differently sized roads referring to the same endpoint still meet. Numeric
 * points, calibrated plans and ink keep their explicit original coordinates. */
export function routeExtent(plan:Instructions,span:number){
  const lines=plan.actions.filter(a=>a.action==='path')
    .filter(a=>a.points?.some(p=>typeof p==='string'))
  const limit=span/2
  if(!lines.length)return limit
  const half=Math.max(...lines.map(l=>l.width/2+(l.use==='road'&&l.border!==false&&l.points!.length>2?kerbHalfWidth:0)))
  if(half>=limit)throw Error('路比地图还宽，请加大地图或把路变窄。')
  const max=limit-half
  let size=max
  for(const line of lines){
    if(!line.points?.every((p):p is Direction=>typeof p==='string'))continue
    const controls=line.points.map(place=>bearingPoint(place,max))
    // Cubic control hull encloses every sample regardless of tessellation.
    const {curve}=pathSchema.parse({kind:'path',points:controls})
    for(const point of curveHull(controls,curve)){
      const reach=Math.max(Math.abs(point[0]),Math.abs(point[1]))
      if(reach>max)size=Math.min(size,max*max/reach)
    }
  }
  return size
}
