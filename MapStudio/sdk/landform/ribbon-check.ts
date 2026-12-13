import { dist, horizontal, inside, mid, rect, rotate, v3, type Compiled, type Road, type XZ } from '../index.js'
import { boundary, touches, type Boundary } from '../corridor.js'
import { bankBlend, checkShore } from '../road-shore.js'
import { bridgeStructure,bridgeSection } from './bridge.js'
import { Blocked, type Rules } from './types.js'

/** A dry centre line is insufficient. Sample the actual clipped street cells,
 * including fan turns, before adding the 55 mm pavement offset. */
function dry(site:Compiled,road:Road,water:number){
  const {ground}=site
  let probes=0
  function probe(p:XZ){
    if(++probes>1_500_000)throw new Blocked('budget','岸边测量超出范围，请分段画路。',v3(p,water))
    if(ground.height(p)<water-1e-6)
      throw new Blocked('water','路面或路边进入水域，请向岸内移或改用桥。',v3(p,water))
  }
  // Reuse the shore solver's sub-grid brush witnesses. Only the actual road
  // footprint counts here. A flat-cut end must not acquire a round cap.
  if(ground.masks.some(m=>m.patch.mode==='level'||m.patch.mode==='raise')){
    checkShore(road.curve,Math.max(0,road.width/2-bankBlend),water,p=>{
      if(road.curve.nearest(p,true).distance<=road.width/2)probe(p)
      return water
    },road.node.name,ground.masks)
  }
  const pitch=.25
  for(const {a,b} of ground.sections(road).cells){
    const n=Math.max(1,Math.ceil(Math.max(dist(a.center,b.center),dist(a.edge,b.edge))/pitch))
    const m=Math.max(1,Math.ceil(Math.max(a.width,b.width)/pitch))
    for(let i=0;i<=n;i++){
      const center=mid(a.center,b.center,i/n),edge=mid(a.edge,b.edge,i/n)
      for(let j=0;j<=m;j++)probe(mid(center,edge,j/m))
    }
  }
}

/** The walker already checks its own body. A locked post or fence can be
 * entirely outside that body, yet inside the proposed pavement. Intersect
 * the actual plan polygons, then compare elevations only on overlapping cells. */
export function checkRibbon(site:Compiled,road:Road,c:Rules):void{
  const {ground}=site,bridge=road.route.use==='bridge'
  if(!bridge&&site.world.terrain.water!==null)dry(site,road,site.world.terrain.water)
  const locks=new Set(site.world.nodes.filter(n=>n.locked).map(n=>n.id))
  if(!locks.size)return
  const blockers:{id:string,shape:Boundary,range:(p:XZ)=>number[],axis?:Road['curve']}[]=[]
  for(const o of site.obstacles){
    const n=site.byId.get(o.id)
    if(!n||!locks.has(n.sourceId)||n.id===road.node.id)continue
    if(road.curve.nearest(o.center).distance>road.width/2+.11+Math.hypot(...o.half))continue
    const shape=o.round?boundary([o.center],o.half[0]):boundary(
      rect([0,0],2*o.half[0],2*o.half[1]).map(p=>{
        const [x,z]=rotate(p,o.yaw)
        return [o.center[0]+x,o.center[1]+z] as XZ
      }))
    blockers.push({id:o.id,shape,range:()=>[o.low,o.high]})
  }
  for(const other of ground.roads.values()){
    const {node,route,curve,width}=other
    if(!node.visible||!node.locked||!['wall','rail','fence'].includes(route.use))continue
    const wall=route.use==='wall'
    blockers.push({id:node.id,axis:curve,shape:boundary(curve.points,width/2+(wall?.11:0),false),range:p=>{
      const deck=ground.roadHeight(other,curve.nearest(p).t)
      return wall?[deck-.32,deck-.32+2.35+.09]:[deck-.135,deck+1.095]
    }})
  }
  if(!blockers.length)return
  const work={edges:0,error:'沿线锁定物件过多，请分段画路。'}
  function check(poly:XZ[],heights?:number[]){
    for(const {id,shape,range,axis} of blockers){
      if(!poly.some((p,i)=>touches(p,poly[(i+1)%poly.length],shape,0,work))&&
        !inside(shape.points[0],poly)&&!(shape.closed&&inside(poly[0],shape.points)))continue
      const y=heights??poly.map(p=>ground.streetHeight(road,p))
      const center=mid(poly[0],poly[2])
      const witness=axis?axis.at(axis.nearest(center).t).point:shape.box.center
      const p=inside(witness,poly)?witness:center
      const [low,high]=range(p)
      if(high<=Math.min(...y)-(bridge?bridgeSection.beamDepth:.055)||low>=Math.max(...y)+c.height)continue
      const name=site.byId.get(id)?.name??id
      throw new Blocked('fixed','路幅碰到锁定的「'+name+'」，请移开或收窄道路。',v3(p,Math.max(...y)),id)
    }
  }
  if(bridge){
    const panels=bridgeStructure(ground,road).panels
    for(let i=1;i<panels.length;i++){
      const a=panels[i-1],b=panels[i]
      const corners=[a.left,b.left,b.right,a.right]
      check(corners.map(horizontal),corners.map(p=>p[1]))
    }
  }else{
    const {cells,tops}=ground.sections(road)
    for(const {a,b} of cells)check([a.center,b.center,b.edge,a.edge])
    for(const top of tops.values())check(top.map(horizontal),top.map(p=>p[1]))
  }
}
