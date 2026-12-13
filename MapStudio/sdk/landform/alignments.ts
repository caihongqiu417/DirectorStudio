import { bounds,buildNavigation,Curve,horizontal,NavigationGraph,simplify,
  type Compiled,type Passage,type XZ } from '../index.js'
import {corridorCheck} from './corridor.js'
import {traverses} from './traverses.js'
import type {Alignment,Rules} from './types.js'

/** Reweight existing directed passages. A cell centre on a raised deck
 * is only a hint. Author the road against the ground and walk it again. */
function contours(site:Compiled,stroke:Curve,area:XZ[],width:number,c:Rules,options:Alignment[]){
  const box=bounds(area),extent=site.world.terrain.span/2
  const spacing=Math.max(width,Math.max(box.width,box.depth)/30)
  const a=stroke.points[0],b=stroke.points.at(-1)!
  const window:[XZ,XZ]=[[Math.max(-extent,box.left),Math.max(-extent,box.top)],
    [Math.min(extent,box.right),Math.min(extent,box.bottom)]]
  const graph=buildNavigation(site,{worldId:site.world.id,markers:[{id:'a',at:a},{id:'b',at:b}]},{
    mode:'hex',window,spacing,radius:Math.max(c.radius,width/2),height:c.height,step:c.step,drop:c.drop
  })
  const edges=graph.edges.flat()
  for(const graded of [false,true]){
    const free=corridorCheck(site,c,area,width,graded)
    const passages:Passage[]=[]
    for(const e of edges){
      const from=horizontal(e.points[0]),to=horizontal(e.points.at(-1)!)
      if(!free(from,to))continue
      let ink=0
      for(const p of e.points)ink+=stroke.nearest(horizontal(p)).distance/spacing
      const ratio=Math.tan(e.maxSlope*Math.PI/180)/Math.max(.02,c.maxGrade)
      // Only a seed. A hill too steep to follow may still be gradeable.
      const penalty=graded?Math.max(0,ratio-1)**2:ratio**2
      passages.push({...e,cost:e.length*(1+ink/e.points.length+penalty)})
    }
    const route=new NavigationGraph(graph.vertices,graph.markers,[],passages,graph.samples).route('a','b')
    if(!route)continue
    // Simplification and smoothing must not erase a turn protecting a
    // narrow inlet. The original grid edges are the final fallback.
    const line=[a,...route.segments.map(edge=>horizontal(edge.points.at(-1)!))]
    const legal=(path:XZ[])=>path.slice(1).every((p,i)=>free(path[i],p))
    const candidates=[simplify(line,spacing*.68),simplify(line,width/4),line]
    for(const points of candidates){
      if(points.length<3||points.length>1024||!legal(points))continue
      const curve=legal(new Curve(points,.8,.85).points)?.8:0
      options.push({kind:graded?'grade':'follow',points,curve,limit:graded?Math.max(.02,c.maxGrade):undefined})
      break
    }
  }
}

/** All constructions share fixed endpoints. Keep the ink in the search even
 * when infeasible so its diagnostics describe what the player actually drew. */
export function alignments(site:Compiled,c:Rules,stroke:Curve,area:XZ[],width:number,
  onWarning:(error:unknown)=>void,ink?:XZ[]){
  const result:Alignment[]=[]
  const tolerance=Math.min(.3,width*.1,c.maxDeviationM??Infinity)
  const points=tolerance===0&&ink?ink:simplify(stroke.points,tolerance)
  const direct=[points[0],points.at(-1)!]
  const grade=Math.max(.02,c.maxGrade)
  function land(path:XZ[],curve:number){
    result.push({kind:'follow',points:path,curve},{kind:'grade',points:path,curve,limit:grade})
  }
  // Retain sharp corners for a hard zero deviation constraint.
  const smooth=c.maxDeviationM===0?0:.65
  land(points,smooth)
  if(points.length>2)land(direct,0)
  if(c.maxDeviationM!==0){
    try{contours(site,stroke,area,width,c,result)}catch(e){onWarning(e)}
    try{result.push(...traverses(site,c,stroke,area,width))}catch(e){onWarning(e)}
  }
  result.push({kind:'bridge',points:direct,curve:0})
  if(points.length>2)result.push({kind:'bridge',points,curve:smooth})
  const seen=new Set<string>()
  return result.filter(r=>{
    const key=JSON.stringify([r.kind,r.points,r.curve,r.limit])
    if(seen.has(key))return false
    seen.add(key)
    return true
  })
}
