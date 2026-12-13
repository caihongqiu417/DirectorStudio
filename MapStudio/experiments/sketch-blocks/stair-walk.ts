import {add,check,inspectAssembly,place,worldPoints,type Recipe} from '../../sdk/assembly-query.js'
import {dist,horizontal,inside,mid,v3,walk,walker,type Compiled,type XYZ,type XZ} from '../../sdk/index.js'
import {floorPath} from './floor-path.js'
import {stairLine,stairPlan,type Flight} from './stairs.js'
import {roofOf} from './roof.js'

export type Trip={flight:Flight,up:XYZ[],down:XYZ[],anchors:XYZ[],fromDoor:boolean,clearance:number}
const cache=new WeakMap<Compiled,Map<string,Trip[]>>()
const err=(a:XYZ,b:XYZ)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
/** Replay both directions with SDK walk. Never replace the sampled floor
 * with an interpolated Y or count a slide along a rail as a pass. */
export function steps(site:Compiled,anchors:XYZ[],spacing=.105){
  let p=anchors[0],clearance=Infinity
  const points=[p]
  for(const q of anchors.slice(1)){
    const a=horizontal(p),b=horizontal(q)
    const count=Math.max(1,Math.ceil(dist(a,b)/spacing))
    for(let j=1;j<=count;j++){
      const target=mid(a,b,j/count)
      const hit=walk(site,p,target[0]-p[0],target[1]-p[2])
      const room=site.ground.walkSpace(target,hit[1],walker.step)
      if(dist(horizontal(hit),target)>.00001||Math.abs(hit[1]-p[1])>.26||Math.abs(room.floor-hit[1])>.00001||
        room.ceiling-room.floor<walker.height)return
      clearance=Math.min(clearance,room.ceiling-room.floor)
      points.push(hit);p=hit
    }
    if(err(p,q)>.00002)return
  }
  return {points,clearance}
}
export function stairTrips(site:Compiled,r:Recipe):Trip[]{
  if(!cache.has(site))cache.set(site,new Map())
  const saved=cache.get(site)!,prior=saved.get(r.id)
  if(prior)return prior
  const spec=roofOf(site.world,r.id)
  if(!spec?.masses?.some(m=>m.stairs)){saved.set(r.id,[]);return []}
  const flights=stairPlan(r,spec)
  const trips:Trip[]=[]
  const project=(points:XZ[])=>points.map(p=>place(r.sketch,p))
  const outer=worldPoints(r)
  const doors=inspectAssembly(site,r).passages.map(d=>{
    const k=1+r.parameters.thickness/2
    const dir=inside(add(d.point,d.normal,k),outer)?k:-k
    return [add(d.point,d.normal,-dir),add(d.point,d.normal,dir)].map(p=>v3(p,site.ground.height(p)))
  })
  for(const f of flights){
    const line=stairLine(r,f),first=line[0]
    const parent=trips.find(t=>t.flight.id===f.parent)
    const starts=parent?[parent.anchors]:doors
    const outline=parent?project(spec.masses[f.parent-1].points):outer
    const blocks=flights.filter(t=>t.parent===f.parent).map(t=>project(t.lower))
    if(parent)blocks.push(project(parent.flight.upper))
    let anchors:XYZ[]|undefined
    if(!starts.length)anchors=line
    for(const start of starts){
      const connector=floorPath(site,start.at(-1)!,first,outline,blocks)
      if(connector){
        anchors=[...start,...connector.slice(1,-1),...line]
        break
      }
    }
    check(anchors,'走不到第 '+f.id+' 块上层的起步处，请换个楼梯位置或移开障碍。')
    const up=steps(site,anchors),down=steps(site,anchors.slice().reverse())
    check(up&&down,'第 '+f.id+' 块上层的梯口不通，请换位置、增加净空或移开障碍。')
    trips.push({flight:f,up:up.points,down:down.points,anchors,fromDoor:doors.length>0,clearance:Math.min(up.clearance,down.clearance)})
  }
  saved.set(r.id,trips)
  return trips
}
