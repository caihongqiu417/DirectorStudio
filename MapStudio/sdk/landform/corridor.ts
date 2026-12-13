import {clamp,doorPoint,inside,kerbHalfWidth,segmentT,mid,dist,v3,type Compiled,type XZ,type Road} from '../index.js'
import {boundary,touches,type Boundary} from '../corridor.js'
import {bridgeExtent} from './bridge.js'
import {Blocked,type Rules} from './types.js'

/** All widths and lateral clearances are horizontal metres. For the
 * ordinary road this is the full support of fitRoadbeds.surface, including
 * the part beyond bankBlend. For water it is the visible wet ribbon. */
export function riverHalfWidth(width:number){return width*.56}
export function shoulderWidth(width:number){return clamp(width+.4,2.4,12)}
export function landReach(width:number,graded:boolean,border=false){
  return width/2+(graded?shoulderWidth(width):border?kerbHalfWidth:0)
}
export function reach(road:Road){
  return road.route.use==='bridge'?bridgeExtent(road.width):
    landReach(road.width,road.route.gradeLimit!==undefined,road.route.border)
}

type Zone={outline:Boundary,reason:string,message:string,id?:string}
type Door={p:XZ,id:string,message:string}
type Policy={width:number,graded:boolean,border?:boolean,bridge?:boolean}
type Conflict={reason:string,message:string,id?:string,point:XZ}

/** Build once per design width and layer. The grid, traverse synthesis,
 * ink validation and opt-in width search all test the same swept segment.
 * An outline crossing cannot be missed between height probes. */
export function corridor(site:Compiled,c:Rules,area:XZ[],policy:Policy){
  const {ground}=site
  const margin=policy.bridge?bridgeExtent(policy.width):landReach(policy.width,policy.graded,policy.border)
  const limit=boundary(area),extent=site.world.terrain.span/2-margin
  const zones:Zone[]=c.avoid.map(loop=>({outline:boundary(loop),reason:'protected',message:'施工范围碰到禁入区。'}))
  const doors:Door[]=[]
  for(const mask of ground.masks){
    const mode=mask.patch.mode
    if(mode==='water'){
      if(!policy.bridge)zones.push({outline:boundary(mask.points),reason:'water',id:mask.node.id,
        message:'施工范围碰到「'+mask.node.name+'」，请绕开或跨越。'})
    }else if(mode==='protect'||mask.node.locked){
      zones.push({outline:boundary(mask.points),reason:'protected',id:mask.node.id,
        message:'施工范围碰到「'+mask.node.name+'」的保护区。'})
    }
  }
  for(const r of ground.roads.values()){
    if(!r.node.visible||r.route.use!=='river'||policy.bridge)continue
    zones.push({outline:boundary(r.curve.points,riverHalfWidth(r.width),false),reason:'river',id:r.node.id,
      message:'路面或路肩碰到「'+r.node.name+'」，须留出河面和路肩，或改走桥上。'})
  }
  for(const n of site.objects){
    if(n.body.kind!=='building'||n.body.entry==='closed')continue
    for(const side of ['front','back'] as const){
      if(side==='back'&&n.body.entry!=='through')continue
      doors.push({p:doorPoint(n,side),id:n.id,message:'请让路肩避开「'+n.name+'」的'+(side==='front'?'前门':'后门')+'。'})
    }
  }
  const work={edges:0}
  function conflict(a:XZ,b:XZ):Conflict|undefined{
    if(!inside(a,area)||touches(a,b,limit,margin-1e-7,work))
      return {reason:'scope',message:'路面与路肩须在圈内，中心线距边界至少 '+margin.toFixed(2)+' 米。',point:a}
    if(Math.max(Math.abs(a[0]),Math.abs(a[1]),Math.abs(b[0]),Math.abs(b[1]))>extent+1e-7)
      return {reason:'boundary',message:'路面或整平区超出地块边界。',point:a}
    for(const z of zones){
      if(z.outline.closed&&inside(a,z.outline.points)||touches(a,b,z.outline,margin,work))
        return {reason:z.reason,message:z.message,point:a,id:z.id}
    }
    for(const d of doors)if(dist(mid(a,b,segmentT(d.p,a,b)),d.p)<margin+c.radius)
      return {reason:'door',message:d.message,id:d.id,point:d.p}
  }
  return {
    free:(a:XZ,b:XZ)=>!conflict(a,b),
    require(path:XZ[]){
      for(let i=1;i<path.length;i++){
        const bad=conflict(path[i-1],path[i])
        if(bad)throw new Blocked(bad.reason,bad.message,v3(bad.point,ground.height(bad.point)),bad.id)
      }
    }
  }
}
export function corridorCheck(site:Compiled,c:Rules,area:XZ[],width:number,graded:boolean){
  return corridor(site,c,area,{width,graded}).free
}
