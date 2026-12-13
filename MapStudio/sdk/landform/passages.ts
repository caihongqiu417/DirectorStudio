import { buildNavigation, deg, horizontal, NavigationGraph, overlaps, replayWalk, v3,
  type Compiled, type Journey, type Rejection, type Road } from '../index.js'
import { Blocked, type Rules } from './types.js'
import { bridgeStructure, compileLandform } from './bridge.js'

const reason:Record<Rejection['reason'],string>={
  obstacle:'被物件挡住',overhead:'头顶净空不足',step:'上行台阶过高',drop:'下行落差过大',
  boundary:'身体越界',water:'路面没入水下',unsupported:'路面埋进地形',narrow:'净宽不足',
  region:'进入禁区',slope:'坡度过大',jump:'需要跳跃'
}

/** Footings and approach transitions are construction constraints, separate
 * from traversal. Pier and beam clearances come from the compiled volumes
 * in ordinary buildNavigation and walk, including routes we did not author. */
function bridgeSite(site:Compiled,road:Road,trip:Journey,c:Rules){
  const {ground}=site
  const structure=bridgeStructure(ground,road)
  if(structure.clearWidth<2*c.radius)
    throw new Blocked('width','桥边支撑之间只有 '+structure.clearWidth.toFixed(2)+' 米。',trip.points[0])
  for(const t of [0,1]){
    const p=road.curve.at(t).point,y=ground.roadHeight(road,t)
    const water=ground.waterAt(p)
    if(water!==null&&ground.height(p)<water||Math.abs(y-ground.height(p))>Math.min(c.step,c.drop))
      throw new Blocked('abutment','桥端没有可上下的干地，请将端点移到岸上。',v3(p,y))
  }
  const otherObstacles=site.obstacles.filter(o=>o.id!==road.node.id)
  for(const piece of structure.obstacles){
    if(piece.bridgePart!=='pier')continue
    const {center:p,half:[radius]}=piece
    for(const o of otherObstacles){
      if(o.high>piece.low&&o.low<piece.high&&overlaps(o,p,radius))
        throw new Blocked('pier','桥墩占用已有物件。',v3(p,ground.height(p)),o.id)
    }
    for(const other of ground.decks){
      if(other===road)continue
      const hit=other.curve.nearest(p)
      if(hit.distance>other.width/2+radius)continue
      const y=ground.roadHeight(other,hit.t)
      if(y>=piece.low&&y<piece.high)
        throw new Blocked('pier','桥墩占用已有路线「'+other.node.name+'」。',v3(p,y),other.node.id)
    }
  }
  for(const {left,right} of structure.panels)for(const at of [left,right]){
    if(ground.height(horizontal(at))>at[1]+1e-6)
      throw new Blocked('unsupported','桥面侧边埋进山坡。',at)
  }
  return structure.clearWidth
}

// Preserve the first rejection from the shared navigation graph, including
// its sample position. Resolve a part name only for the player-facing report.
function reject(site:Compiled,bad:Rejection,c:Rules):never{
  const name=bad.blocker?site.byId.get(bad.blocker)?.name:undefined
  const p=horizontal(bad.at),y=bad.at[1]
  const hit=bad.blocker&&site.obstacles.find(o=>o.id===bad.blocker&&o.high>y&&o.low<y+c.height&&overlaps(o,p,c.radius))
  if(hit&&'bridgePart' in hit){
    const part=String(hit.bridgePart)
    const what=part==='pier'?'桥墩':part==='beam'?'边梁':'栏杆'
    throw new Blocked(part,'会碰到「'+name+'」的'+what+'。',bad.at,bad.blocker)
  }
  throw new Blocked(bad.reason,reason[bad.reason]+(name?'（'+name+'）':'')+'。',bad.at,bad.blocker)
}

/** A faster existing route cannot validate this proposal. Keep the SDK's
 * evaluated passages and endpoints, excluding turns onto unrelated decks. */
export function verifyPassage(site:Compiled,id:string,c:Rules){
  site=compileLandform(site)
  const road=site.ground.roads.get(id)!
  const rules={radius:c.radius,height:c.height,step:c.step,drop:c.drop,resolution:.125}
  const graph=buildNavigation(site,{worldId:site.world.id,markers:[
    {id:'start',path:id,t:0},{id:'end',path:id,t:1}
  ]},rules)
  const local=new NavigationGraph(graph.vertices,graph.markers,graph.rejections,
    graph.edges.flat().filter(e=>e.kind==='approach'||e.kind==='path'&&e.source===id),graph.samples)
  const forward=local.route('start','end'),reverse=local.route('end','start')
  if(!forward||!reverse){
    const bad=graph.rejections.find(r=>r.source===id)
    if(!bad)throw new Blocked('link','没有连续的往返路面。')
    reject(site,bad,c)
  }
  const obstruction=graph.rejections.find(r=>r.source&&r.source!==id&&r.blocker===id)
  if(obstruction)throw new Blocked('underpass','会堵住现有路线「'+site.byId.get(obstruction.source!)?.name+'」。',
    obstruction.at,obstruction.source)
  function replay(trip:Journey){
    const first=trip.points[0],p=horizontal(first)
    const floor=site.ground.floor(p,site.ground.height(p),c.step)
    if(Math.abs(first[1]-floor)>1e-5)throw new Blocked('layer','入口在另一层，不能从地面直接走上去。',first)
    const answer=replayWalk(site,trip,rules)
    if(answer.maxError===undefined)throw new Blocked('jump','无法用步行复现。')
    if(answer.maxError>1e-5){
      const i=answer.maxIndex
      const feet=answer.maxErrorAt
      const dy=site.ground.floor(horizontal(feet),trip.points[Math.max(0,i-1)][1],c.step)-feet[1]
      throw new Blocked(dy>0?'sink':dy<0?'float':'blocked',
        '试走与路面偏离 '+answer.maxError.toFixed(3)+' 米。',feet)
    }
    return answer.maxError
  }
  const clear=road.route.use==='bridge'?bridgeSite(site,road,forward,c):road.width
  return {widthM:Math.min(clear,forward.minWidth??Infinity),headroomM:forward.minHeadroom,
    points:forward.points,lengthM:forward.length,
    maxGrade:Math.max(Math.tan(forward.maxSlope*deg),site.ground.roadbeds?.reports.get(id)?.peakGrade??0),
    forwardErrorM:replay(forward),reverseErrorM:replay(reverse)}
}
