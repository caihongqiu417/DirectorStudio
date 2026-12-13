import {obstacleSweep,supportProfile,type FootContact} from './walk-segment.js'
import { z } from 'zod'
import { walk, walker, type Compiled, type Obstacle } from './compiler.js'
import type { Road } from './land.js'
import { deg, dist, edgeDistance, horizontal, inside, lerp, mid, rotate, v3, worldXZ } from './geometry.js'
import { xz, xyz, type XZ, type XYZ } from './model.js'
import { crossings, epsilon, gridPoint, NavigationGraph, navigationSchema,
  type NavigationInput, type Passage, type Rejection, type Journey } from './network.js'

const positive=z.number().positive()
const nonnegative=z.number().nonnegative()
/** Dimensions in metres. Body, step and drop defaults follow compiler.walk.
 * Analysis adds configurable water, slope, area and overhead constraints.
 * Explicit jump links are disabled until the client specifies both limits. */
export const traversalSchema=z.strictObject({
  mode:z.enum(['paths','links','square','hex']).default('paths'),
  spacing:positive.default(1),
  window:z.tuple([xz,xz]).optional(),
  radius:positive.default(walker.radius),height:positive.default(walker.height),
  step:nonnegative.default(walker.step),drop:nonnegative.default(walker.drop),
  slope:nonnegative.max(90).default(90),wade:nonnegative.default(walker.wade),
  maxJumpSpan:nonnegative.default(0),maxJumpLift:nonnegative.default(0),
  resolution:positive.optional(),
  blockedRegions:z.array(z.string()).default([]),
  regionCosts:z.record(z.string(),positive).default({}),
  closedLinks:z.array(z.string()).default([]),
  // Explicit resource budgets. Never coarsen a grid to make a search pass.
  maxCells:z.number().int().positive().default(65536),
  maxSamples:z.number().int().positive().default(2000000),
})
export type Traversal=z.input<typeof traversalSchema>

function clearance(o:Obstacle,p:XZ){
  if(o.round)return dist(o.center,p)-o.half[0]
  const [x,z]=rotate([p[0]-o.center[0],p[1]-o.center[1]],-o.yaw)
  // Same conservative box expansion as compiler.overlaps.
  return Math.max(Math.abs(x)-o.half[0],Math.abs(z)-o.half[1])
}
function routes(site:Compiled){
  const visible=[...site.ground.roads.values()].filter(r=>r.node.visible)
  return {
    decks:site.ground.decks,
    barriers:visible.filter(r=>['wall','rail','fence'].includes(r.route.use)),
  }
}

/** Line test against the compiled proxies, not GPU pixel visibility. Walls
 * follow walk's blocking footprints. Rail/fence openings have no opaque proxy. */
export function traceSight(site:Compiled,from:XYZ,to:XYZ,resolution=.1){
  xyz.parse(from)
  xyz.parse(to)
  const {ground,obstacles}=site,{decks,barriers}=routes(site)
  const distance=Math.hypot(from[0]-to[0],from[1]-to[1],from[2]-to[2])
  const steps=Math.max(1,Math.ceil(distance/positive.parse(resolution)))
  if(steps>2000000)throw Error('视线采样过密，请加大采样间隔。')
  const last=new Map<Road,number>()
  for(let i=0;i<=steps;i++){
    const t=i/steps,p=mid(horizontal(from),horizontal(to),t),y=lerp(from[1],to[1],t)
    const hit=(kind:'terrain'|'object'|'path',id?:string)=>({kind,id,point:v3(p,y),distance:t*distance})
    if(y<ground.height(p))return hit('terrain')
    for(const o of obstacles)if(o.low<=y&&o.high>=y&&clearance(o,p)<=0)return hit('object',o.id)
    if(site.sections)for(const s of site.sections)
      if(s.at(p).some(q=>q.low<=y&&q.high>=y))return hit('object',s.id)
    for(const r of barriers)if(r.route.use==='wall'&&r.curve.nearest(p).distance<=r.width/2)return hit('path',r.node.id)
    for(const r of decks){
      const at=ground.deckAt(r,p)
      if(!at){ last.delete(r);continue }
      const delta=y-at.y
      if(Math.abs(delta)<epsilon||delta*(last.get(r)??delta)<0)return hit('path',r.node.id)
      last.set(r,delta)
    }
  }
  return null
}

/** Build a read-only analysis of one compiled snapshot. Recompile and build
 * again for a preview: changing a bridge, blocker or marker invalidates costs. */
export function buildNavigation(site:Compiled,input:NavigationInput,rules:Traversal={}):NavigationGraph {
  const data=navigationSchema.parse(input),cfg=traversalSchema.parse(rules)
  if(data.worldId!==site.world.id)throw Error('路线标记与世界编号不匹配。')
  const {ground,obstacles}=site,{decks,barriers}=routes(site)
  const extent=site.world.terrain.span/2
  const blocked=new Set(cfg.blockedRegions),closed=new Set(cfg.closedLinks)
  const regionIds=new Set(data.regions.map(r=>r.id)),linkIds=new Set(data.links.map(l=>l.id))
  for(const id of [...blocked,...Object.keys(cfg.regionCosts)])if(!regionIds.has(id))throw Error('未知区域 '+id)
  for(const id of closed)if(!linkIds.has(id))throw Error('未知连接 '+id)
  const resolution=Math.min(cfg.radius,cfg.resolution??cfg.radius)
  const vertices:XYZ[]=[],passages:Passage[]=[],rejections:Rejection[]=[]
  const markers=new Map<string,number>(),cuts=new Map<Road,Map<number,{index:number,t:number}>>()
  let samples=0
  function add(p:XYZ){return vertices.push(p)-1}
  function stopAt(road:Road,t:number){
    const stops=cuts.get(road)!
    const key=Math.round(t*road.curve.length/epsilon)
    if(!stops.has(key))stops.set(key,{index:add(v3(road.curve.at(t).point,ground.roadHeight(road,t))),t})
    return stops.get(key)!.index
  }
  const station=(road:Road,t:number)=>({road,t})
  const anchors=new Map<string,ReturnType<typeof station>>()
  for(const m of data.markers){
    let pos:XYZ
    if('path' in m){
      const road=decks.find(r=>r.node.id===m.path)
      if(!road)throw Error('标记引用的可见道路不存在 '+m.path)
      pos=v3(road.curve.at(m.t).point,ground.roadHeight(road,m.t))
      anchors.set(m.id,station(road,m.t))
    }else{
      // Local offsets follow the actual compiled pose, including path
      // attachments and extracted instances. Never snap through a wall.
      let p:XZ
      if('object' in m){
        const node=site.byId.get(m.object)
        if(!node||node.body.kind==='path'||node.body.kind==='patch')throw Error('标记缺少可见的定位物件 '+m.object)
        p=worldXZ(node,m.offset)
      }else p=m.at
      const y=ground.floor(p,ground.height(p),cfg.step)
      pos=v3(p,y)
      if(cfg.mode==='paths'){
        let best=Infinity
        for(const r of decks){
          const hit=ground.deckAt(r,p)
          if(!hit||hit.distance>=best||Math.abs(hit.y-y)>cfg.step)continue
          best=hit.distance
          anchors.set(m.id,station(r,hit.t))
        }
      }
    }
    markers.set(m.id,add(pos))
  }
  type Span={road:Road,start:number,end:number}
  function connect(from:number,to:number,kind:Passage['kind'],source?:string,span?:Span,lift=0){
    if(from===to)return
    const a=vertices[from],b=vertices[to],start=horizontal(a),end=horizontal(b)
    const run=span?Math.abs(span.end-span.start)*span.road.curve.length:dist(start,end)
    const fail=(reason:Rejection['reason'],at:XYZ,blocker?:string)=>{
      rejections.push({reason,at,blocker,source})
    }
    if(lift>0&&(run>cfg.maxJumpSpan||lift>cfg.maxJumpLift||Math.abs(b[1]-a[1])>cfg.maxJumpLift))
      return fail('jump',a)
    // Bound the step along a jump even near takeoff where the velocity is highest.
    let count=Math.max(1,Math.ceil((run+(lift?4*lift+Math.abs(b[1]-a[1]):0))/resolution))
    if(samples+count+1>cfg.maxSamples)throw Error('超过路线采样预算，请分区测量或提高 maxSamples。')
    const stations:number[]=[]
    if(span){
      // Retain every polyline vertex. Uniform sampling alone cuts across
      // sharp corners and yields systematically shorter route lengths.
      const {start,end,road:{curve}}=span
      const lo=Math.min(start,end),hi=Math.max(start,end)
      stations.push(lo)
      function append(u:number){
        const last=stations.at(-1)!
        const n=Math.max(1,Math.ceil((u-last)*curve.length/resolution))
        if(samples+stations.length+n>cfg.maxSamples)throw Error('超过路线采样预算，请分区测量或提高 maxSamples。')
        for(let i=1;i<=n;i++)stations.push(lerp(last,u,i/n))
      }
      let left=0,right=curve.lengths.length
      while(left<right){
        const m=(left+right)>>1
        if(curve.lengths[m]<=lo*curve.length+epsilon)left=m+1
        else right=m
      }
      for(let i=left;i<curve.lengths.length&&curve.lengths[i]<hi*curve.length-epsilon;i++)append(curve.lengths[i]/curve.length)
      append(hi)
      if(start>end)stations.reverse()
      count=stations.length-1
    }
    let length=0,cost=0,ascent=0,descent=0,maxSlope=0
    let minWidth=span?span.road.width:Infinity,minHeadroom=Infinity
    if(minWidth+epsilon<2*cfg.radius)return fail('narrow',a,source)
    const points:XYZ[]=[]
    let previous=a,lastRate=1,priorContact:FootContact|undefined
    function spend(){
      if(++samples>cfg.maxSamples)throw Error('超过路线采样预算，请分区测量或提高 maxSamples。')
    }
    const airborne=lift>0?new Map<Road,number>():null
    for(let i=0;i<=count;i++){
      spend()
      const t=i/count,u=span?stations[i]:0
      const p=span?span.road.curve.at(u).point:mid(start,end,t)
      // A composed ground can supply both a tread and the underside of a
      // member above it. Keep that interval when sampling the route. Such
      // members need not have a separate bounding box in site.obstacles.
      const contact:FootContact|undefined=span||lift?undefined:{}
      const space=ground.walkSpace(p,span?ground.roadHeight(span.road,u):i?previous[1]:a[1],cfg.step,contact)
      const y=!i?a[1]:i===count?b[1]:span?ground.roadHeight(span.road,u):
        lift?lerp(a[1],b[1],t)+4*lift*t*(1-t):space.floor
      const here=v3(p,y),dy=y-previous[1]
      points.push(here)
      const flat=dist(horizontal(previous),p)
      if(!lift){
        if(dy>cfg.step+epsilon)return fail('step',here)
        if(-dy>cfg.drop+epsilon)return fail('drop',here)
        if(flat>epsilon){
          let angle=Math.atan2(Math.abs(dy),flat)/deg
          if(contact&&priorContact&&space.floor===y&&
             (contact.owner!==priorContact.owner||contact.level!==priorContact.level)){
            const profile=supportProfile(ground,previous,here,priorContact,contact,cfg.step,epsilon,spend)
            if(profile.up>cfg.step+epsilon)return fail('step',here)
            if(profile.down>cfg.drop+epsilon)return fail('drop',here)
            angle=profile.slope
          }
          maxSlope=Math.max(maxSlope,angle)
          if(angle>cfg.slope+epsilon)return fail('slope',here)
        }
      }
      priorContact=space.floor===y?contact:undefined
      const floor=ground.height(p)
      if(floor>y+epsilon)return fail('unsupported',here)
      const water=ground.waterAt(p)
      if(water!==null&&water-y>cfg.wade+epsilon)return fail('water',here)
      const rim=extent-Math.max(Math.abs(p[0]),Math.abs(p[1]))
      if(rim+epsilon<cfg.radius)return fail('boundary',here)
      minWidth=Math.min(minWidth,2*rim)
      let rate=1
      for(const r of data.regions){
        if(blocked.has(r.id)){
          const d=edgeDistance(p,r.area)
          if(inside(p,r.area)||d<cfg.radius)return fail('region',here,r.id)
          minWidth=Math.min(minWidth,d*2)
        }else if(Object.hasOwn(cfg.regionCosts,r.id)&&inside(p,r.area))rate*=cfg.regionCosts[r.id]
      }
      if(!Number.isFinite(rate)||rate<=0)throw Error('区域代价相乘超出有效范围。')
      for(const o of obstacles){
        if(i&&(!ground.isPlatform(o.id)||lift||o.high>Math.min(previous[1],y)+cfg.step)){
          const hit=obstacleSweep(o,previous,here,cfg.height,minWidth/2)
          if(hit){
            if(hit.gap+epsilon<cfg.radius){
              const at=v3(mid(horizontal(previous),p,hit.t),lerp(previous[1],y,hit.t))
              return fail(o.low>at[1]?'overhead':'obstacle',at,o.id)
            }
            minWidth=Math.min(minWidth,2*hit.gap)
          }
        }
        if(o.high<=y||!lift&&ground.stepEdge(o.id,p,y,cfg.step))continue
        const d=clearance(o,p)
        if(o.low<y+cfg.height){
          if(d+epsilon<cfg.radius)return fail(o.low>y?'overhead':'obstacle',here,o.id)
          minWidth=Math.min(minWidth,2*d)
        }
        if(d<cfg.radius&&o.low>=y)minHeadroom=Math.min(minHeadroom,o.low-y)
      }
      for(const r of barriers){
        const d=r.curve.nearest(p).distance-r.width/2
        if(d+epsilon<cfg.radius)return fail('obstacle',here,r.node.id)
        minWidth=Math.min(minWidth,d*2)
      }
      for(const r of decks){
        if(r===span?.road)continue
        const hit=ground.deckAt(r,p)
        if(!hit){airborne?.delete(r);continue}
        const gap=hit.y-y
        if(Math.abs(gap)<=epsilon&&y-floor>cfg.step){
          if(hit.support+epsilon<cfg.radius)return fail('narrow',here,r.node.id)
          minWidth=Math.min(minWidth,2*hit.support)
        }
        if(airborne){
          const last=airborne.get(r)
          if(last!==undefined&&last*gap<0&&Math.max(gap,last)>cfg.step)return fail('overhead',here,r.node.id)
          airborne.set(r,gap)
        }
        if(gap<=cfg.step+epsilon)continue
        minHeadroom=Math.min(minHeadroom,gap)
        if(gap+epsilon<cfg.height)return fail('overhead',here,r.node.id)
      }
      if(site.sections)for(const {id,side} of site.sections){
        if(!side||side.high<=y||side.low>=y+cfg.height)continue
        const d=inside(p,side.outline)?0:edgeDistance(p,side.outline)
        if(d+epsilon<cfg.radius)return fail(side.low>y?'overhead':'obstacle',here,id)
        minWidth=Math.min(minWidth,2*d)
      }
      if(!lift&&Number.isFinite(space.ceiling)){
        const gap=space.ceiling-y
        if(gap+epsilon<cfg.height)return fail(gap<=epsilon?'obstacle':'overhead',here)
        minHeadroom=Math.min(minHeadroom,gap)
      }
      const distance=Math.hypot(flat,dy)
      ascent+=Math.max(0,dy)
      descent+=Math.max(0,-dy)
      length+=distance
      cost+=distance*(lastRate+rate)/2
      lastRate=rate
      previous=here
    }
    if(!Number.isFinite(cost))throw Error('路径代价超出有效范围。')
    passages.push({from,to,source,kind,lift:lift||undefined,cost,length,ascent,descent,maxSlope,points,minWidth,
      minHeadroom:Number.isFinite(minHeadroom)?minHeadroom:null})
  }
  function both(a:number,b:number,kind:Passage['kind']){
    connect(a,b,kind)
    connect(b,a,kind)
  }

  if(cfg.mode==='paths'){
    for(const road of decks){
      cuts.set(road,new Map())
      stopAt(road,0)
      stopAt(road,1)
    }
    for(const {a,b,ta,tb} of crossings(decks))both(stopAt(a,ta),stopAt(b,tb),'turn')
    for(const [id,{road,t}] of anchors)both(markers.get(id)!,stopAt(road,t),'approach')
    for(const [road,map] of cuts){
      const sorted=[...map.values()].sort((a,b)=>a.t-b.t)
      for(let i=1;i<sorted.length;i++){
        const {index:a,t:start}=sorted[i-1],{index:b,t:end}=sorted[i]
        connect(a,b,'path',road.node.id,{road,start,end})
        connect(b,a,'path',road.node.id,{road,start:end,end:start})
      }
    }
  }

  if(cfg.mode==='square'||cfg.mode==='hex'){
    const {mode,spacing}=cfg
    const [[x0,z0],[x1,z1]]=cfg.window??[[-extent,-extent],[extent,extent]]
    if(x0>=x1||z0>=z1||Math.max(-x0,-z0,x1,z1)>extent)throw Error('格网范围必须在可编辑地块内。')
    const dz=mode==='hex'?spacing*Math.sqrt(3)/2:spacing
    if(extent/dz>Number.MAX_SAFE_INTEGER/2||Math.ceil((z1-z0)/dz)*Math.ceil((x1-x0)/spacing)>cfg.maxCells)
      throw Error('超过格网预算，请指定 window 或提高 maxCells。')
    const cells=new Map<string,number>()
    const key=(q:number,r:number)=>q+','+r
    const neighbors=mode==='hex'?[[-1,0],[0,-1],[1,-1]]:[[-1,0],[0,-1]]
    for(let r=Math.ceil(z0/dz);r<=z1/dz;r++){
      const offset=mode==='hex'?r/2:0
      for(let q=Math.ceil(x0/spacing-offset);q<=x1/spacing-offset;q++){
        const p=gridPoint(mode,q,r,spacing)
        if(Math.max(Math.abs(p[0]),Math.abs(p[1]))>extent-cfg.radius)continue
        if(cells.size>=cfg.maxCells)throw Error('超过格网预算，请指定 window 或提高 maxCells。')
        const v=add(v3(p,ground.floor(p)))
        cells.set(key(q,r),v)
        for(const [dq,dr] of neighbors){
          const neighbor=cells.get(key(q+dq,r+dr))
          if(neighbor!==undefined)both(neighbor,v,'grid')
        }
      }
    }
    // Bind to exactly one nearest centre. Multiple automatic connections
    // would create diagonal shortcuts in a four-connected square grid.
    for(const [id,v] of markers){
      const p=horizontal(vertices[v])
      if(p[0]<x0||p[0]>x1||p[1]<z0||p[1]>z1)throw Error('标记超出格网窗口 '+id)
      const row=p[1]/dz
      let best=Infinity,target:number|undefined
      for(const r of [Math.floor(row),Math.ceil(row)]){
        const col=p[0]/spacing-(mode==='hex'?r/2:0)
        for(const q of [Math.floor(col),Math.ceil(col)]){
          const n=cells.get(key(q,r))
          if(n===undefined)continue
          const d=dist(p,horizontal(vertices[n]))
          if(d<best){target=n;best=d}
        }
      }
      if(target!==undefined)both(v,target,'approach')
    }
  }
  for(const l of data.links)if(!closed.has(l.id)){
    const a=markers.get(l.from)!,b=markers.get(l.to)!
    connect(a,b,'link',l.id,undefined,l.lift)
    if(l.twoWay)connect(b,a,'link',l.id,undefined,l.lift)
  }
  return new NavigationGraph(vertices,markers,rejections,passages,samples)
}

/** Replay through the same walker as the viewport. Feed the intended
 * displacement and keep accumulated error instead of teleporting back
 * to each planned station. This checks the SDK, not host engine physics. */
export function replayWalk(site:Compiled,route:Journey,rules:Traversal={}){
  if(route.segments.some(e=>e.lift))return {skipped:'jump is not implemented by walk'}
  const cfg=traversalSchema.parse(rules)
  const points=route.points
  let feet=points[0],maxError=0,maxIndex=0
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i]
    feet=walk(site,feet,b[0]-a[0],b[2]-a[2],cfg.radius,cfg.step,cfg)
    const error=Math.hypot(feet[0]-b[0],feet[1]-b[1],feet[2]-b[2])
    if(error>maxError){maxError=error;maxIndex=i}
  }
  const end=points.at(-1)!
  return {feet,maxError,maxIndex,maxErrorAt:points[maxIndex],endError:Math.hypot(feet[0]-end[0],feet[1]-end[1],feet[2]-end[2])}
}
