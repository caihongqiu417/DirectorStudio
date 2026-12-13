import type { World, XZ } from './model.js'
import { Ground, type Road } from './land.js'
import { bounds, clamp, Curve, dist, dist2, inside, localXZ, mid, worldXZ } from './geometry.js'
import {boundary,side,touches,type Boundary} from './corridor.js'
import { streetCells } from './streets.js'

type Answer={points:Map<string,XZ[]>,notes:string[]}
type Candidate={x:number,z:number,scale:number,cost:number}
// A bounded offline proposal search, never an unbounded retry on a flooded
// map. A large authoring batch can be submitted as smaller independent lots.
const sampleBudget=2_000_000
function connected(roads:Road[]){
  const shape=roads.map(r=>{
    const p=r.curve.points,a=p[0],b=p.at(-1)!,length=dist(a,b)
    return {a,b,straight:Math.abs(r.curve.length-length)<1e-6&&length>0,length}
  })
  const groups=roads.map((_,i)=>i)
  const parallel=new Set<number>()
  for(let i=0;i<roads.length;i++)for(let j=0;j<i;j++){
    const p=shape[i],q=shape[j]
    const shared=[p.a,p.b].some(a=>[q.a,q.b].some(b=>dist2(a,b)<1e-10))
    const aligned=p.straight&&q.straight&&
      Math.abs(side(p.a,p.b,q.b)-side(p.a,p.b,q.a))<1e-7*p.length*q.length
    if(!shared&&!aligned)continue
    if(aligned&&!shared)parallel.add(i)
    const from=groups[i],to=groups[j]
    if(from!==to)for(let k=0;k<groups.length;k++)if(groups[k]===from)groups[k]=to
  }
  return [...new Set(groups)].map(id=>({roads:roads.filter((_,i)=>groups[i]===id),
    parallel:[...parallel].some(i=>groups[i]===id)}))
}

/** Pure proposal helper. The caller supplies a candidate world and ONLY the
 * IDs of text-authored new land roads. Never pass ink, reference or edit IDs.
 * Coordinates in the result are local to the original nodes. maxShortening
 * is the maximum fractional loss of centreline length (0 = translate only).
 * Roads sharing endpoints move together. Locked endpoints prevent all motion.
 * A full crossing can slide laterally inside its original half, keeping both
 * ends at the map margin. A crossing on the centre line stays there. */
export function siteLandRoads(world:World,addedIds:ReadonlySet<string>,fixedEnds:ReadonlySet<string>=new Set(),
  maxShortening=.4,crossings:ReadonlySet<string>=new Set()):Answer {
  if(!Number.isFinite(maxShortening)||maxShortening<0||maxShortening>.4)
    throw Error('道路最大缩短比例须在 0 到 0.4 之间。')
  const result:Answer={points:new Map(),notes:[]}
  if(!addedIds.size)return result
  const {span,water}=world.terrain
  if(water===null&&!world.nodes.some(n=>n.visible&&(
    n.body.kind==='patch'&&n.body.mode==='water'||n.body.kind==='path'&&n.body.use==='river')))return result
  // The new alignments may still be under water. Place them on dry ground
  // before solving their vertical profiles, preserving existing earthwork.
  const field=new Ground({...world,nodes:world.nodes.map(n=>{
    if(!addedIds.has(n.id)||n.body.kind!=='path'||n.body.gradeLimit===undefined)return n
    const {gradeLimit,...body}=n.body
    return {...n,body}
  })})
  const active=field.decks.filter(({node,route})=>addedIds.has(node.id)&&!node.locked&&
    !node.anchor&&node.snap==='surface'&&!node.position[1]&&route.use==='road'&&!route.height)
  if(!active.length)return result
  const obstacles:Boundary[]=[]
  for(const r of field.roads.values())if(r.node.visible&&r.route.use==='river')obstacles.push(boundary(r.curve.points,r.width/2,false))
  for(const m of field.masks)if(m.patch.mode==='water')obstacles.push(boundary(m.points))
  // Keep the original plan if it is already dry. Screen the search cheaply
  // before sampling actual trimmed street cells, including the outside turns.
  // Local masks and channels are reserved geometrically, even if a nearby
  // foundation hides part of their water. Keep the global plane underneath.
  const work={edges:0,heights:0}
  function dry(p:XZ){
    if(water===null)return true
    if(++work.heights>sampleBudget)throw Error('本批道路的水面检查量超限。请减少单批条数或分段重画，跨水段改用桥梁。')
    return field.height(p)>=water
  }
  for(const {roads,parallel} of connected(active)){
    const label='「'+roads.map(r=>r.node.name).join('、')+'」'
    const shape=bounds(roads.flatMap(r=>r.curve.points)),origin=shape.center
    const radius=roads.map(r=>r.width/2)
    const full=roads.map(r=>crossings.has(r.node.id))
    const limit=parallel||full.some(Boolean)?0:maxShortening
    const extent=Math.max(shape.width,shape.depth)
    const fixed=roads.some(r=>fixedEnds.has(r.node.id))
    const source=roads.map(r=>r.route.points.map(p=>worldXZ(r.node,p)))
    const shift=(p:XZ,c:Candidate):XZ=>[origin[0]+c.x+(p[0]-origin[0])*c.scale,
      origin[1]+c.z+(p[1]-origin[1])*c.scale]
    const shapeBounds=roads.map(r=>bounds(r.curve.points))
    // Intersection of admissible translation intervals. The axial component
    // stays fixed and the entire shoulder must stay on the requested side.
    const low=[-span,-span],high=[span,span]
    for(const [i,box] of shapeBounds.entries()){
      if(!full[i])continue
      const along=box.width>box.depth?0:1,across=1-along
      low[along]=high[along]=0
      const location=box.center[across]
      if(Math.abs(location)<1e-7)low[across]=high[across]=0
      else if(location>0)low[across]=Math.max(low[across],radius[i]-location)
      else high[across]=Math.min(high[across],-radius[i]-location)
    }
    function fits(c:Candidate){
      if(c.x<low[0]||c.x>high[0]||c.z<low[1]||c.z>high[1])return false
      return shapeBounds.every((box,i)=>{
        const [x,z]=shift(box.center,c),half=span/2-radius[i]+1e-7
        return Math.abs(x)+box.width*c.scale/2<=half&&Math.abs(z)+box.depth*c.scale/2<=half
      })
    }
    const probes=roads.map(r=>[0,1,.5,.25,.75,.125,.375,.625,.875].map(t=>r.curve.at(t)))
    const witnesses:{point:XZ,offset:XZ}[]=[]
    function quick(c:Candidate){
      if(!fits(c))return false
      for(const {point,offset} of witnesses){
        const [x,z]=shift(point,c)
        if(!dry([x+offset[0],z+offset[1]]))return false
      }
      for(const [i,row] of probes.entries()){
        let first=true
        for(const {point,right} of row){
          const p=shift(point,c)
          if(!dry(p))return false
          if(water!==null)for(const sign of [-1,1])if(!dry([p[0]+right[0]*radius[i]*sign,p[1]+right[1]*radius[i]*sign]))return false
          if(obstacles.length){
            if(first&&obstacles.some(o=>o.closed&&inside(p,o.points)))return false
            if(obstacles.some(o=>touches(p,p,o,radius[i],work)))return false
            first=false
          }
        }
      }
      return true
    }
    // Rebuild the arc table after a change of scale. Its tessellation count
    // changes with length, so an affine test of old vertices alone is unsafe.
    function valid(c:Candidate,fine=true){
      for(const [i,r] of roads.entries()){
        const curve=c.scale===1&&!c.x&&!c.z?r.curve:new Curve(source[i].map(p=>shift(p,c)),r.route.curve,.85)
        const pts=curve.points,edge=span/2-radius[i]+1e-7
        if(pts.some(([x,z])=>Math.abs(x)>edge||Math.abs(z)>edge))return false
        for(const o of obstacles){
          if(o.closed&&inside(pts[0],o.points))return false
          for(let k=1;k<pts.length;k++)if(touches(pts[k-1],pts[k],o,radius[i],work))return false
        }
        if(water===null)continue
        if(!fine){
          // Approximate search only. Every winning candidate is resampled
          // independently against the actual street cells before returning.
          const count=clamp(Math.ceil(curve.length),16,384)
          for(let j=0;j<=count;j++){
            const {point:[x,z],right:[a,b]}=curve.at(j/count)
            for(const delta of [0,-radius[i],radius[i]])
              if(!dry([x+delta*a,z+delta*b]))return false
          }
          continue
        }
        const pitch=Math.max(.3,span/4096,r.width/32)
        const candidate=curve===r.curve?r:{...r,curve}
        // A failed point becomes a cheap early rejection for the next pass.
        // Store the unscaled lateral offset because the road keeps its width.
        function sample(center:XZ,p:XZ){
          if(dry(p))return true
          witnesses.push({point:[origin[0]+(center[0]-origin[0]-c.x)/c.scale,
            origin[1]+(center[1]-origin[1]-c.z)/c.scale],offset:[p[0]-center[0],p[1]-center[1]]})
          return false
        }
        if(curve.length/pitch+pts.length>100_000)
          throw Error(label+' 的弯道和里程超出一次可精查的范围。请分段重画，跨水段改用桥梁。')
        const checked=new Set<object>()
        for(const cell of streetCells(field,candidate,pitch,.48)){
          for(const section of [cell.a,cell.b]){
            if(checked.has(section))continue
            checked.add(section)
            const {center,edge,width}=section
            if(!sample(center,center)||!sample(center,edge))return false
            const count=Math.ceil(width/pitch)
            for(let k=1;k<count;k++)if(!sample(center,mid(center,edge,k/count)))return false
          }
        }
      }
      return true
    }
    const original={x:0,z:0,scale:1,cost:0}
    if(quick(original)&&valid(original))continue
    function fail(why:string):never{
      throw Error(label+' 的路面遇水或越出地块，'+why+'。请沿陆地重画，跨水段改用桥梁。')
    }
    if(fixed)fail('端点已固定，不能平移或缩短')
    const make=(x:number,z:number,scale:number):Candidate=>({x,z,scale,
      cost:Math.hypot(x,z)+(1-scale)*extent})
    const grid=span/24
    const levels=Math.ceil(limit/.05)
    const candidates:Candidate[]=[]
    for(let k=0;k<=levels;k++){
      const scale=levels?1-limit*k/levels:1
      // Include exact boundary positions and zero even if the regular
      // lattice has no sample in a narrow interval of valid translations.
      function axis(index:0|1){
        // A pinned axis is a single candidate. Let fits() check the same
        // boundary tolerance as valid(). Intersecting exact doubles here
        // drops it when percent-to-metre conversion rounds a margin by 1 ulp.
        if(low[index]===high[index])return [low[index]]
        let lo=low[index],hi=high[index]
        for(const [j,box] of shapeBounds.entries()){
          const room=span/2-radius[j]-(index?box.depth:box.width)*scale/2
          const d=origin[index]+scale*(box.center[index]-origin[index])
          lo=Math.max(lo,-room-d);hi=Math.min(hi,room-d)
        }
        if(lo>hi)return []
        const values=new Set([lo,hi,clamp(0,lo,hi)])
        for(let j=Math.ceil(lo/grid);j<=Math.floor(hi/grid);j++)values.add(j*grid)
        return [...values]
      }
      const zs=axis(1)
      for(const x of axis(0))for(const z of zs)candidates.push(make(x,z,scale))
    }
    candidates.sort((a,b)=>a.cost-b.cost||b.scale-a.scale||a.x-b.x||a.z-b.z)
    // Refine locally, then independently check the proposed winner. If it
    // fails the fine pass, fall back to a checked lattice point.
    function refine(chosen:Candidate){
      for(let step=grid/2;step>=Math.max(.025,grid/256);step/=2){
        const local:Candidate[]=[]
        for(const k of limit?[-1,0,1]:[0])for(const x of [-step,0,step])for(const z of [-step,0,step]){
          const c=make(chosen.x+x,chosen.z+z,clamp(chosen.scale+k*.05*step/grid,1-limit,1))
          if(c.cost<chosen.cost-1e-7)local.push(c)
        }
        for(const c of local.sort((a,b)=>a.cost-b.cost)){
          if(!quick(c)||!valid(c,false))continue
          chosen=c
          break
        }
      }
      return chosen
    }
    function find():Candidate{
      let retries=0
      for(const c of candidates){
        if(!c.cost||!quick(c)||!valid(c,false))continue
        if(retries<6){
          const winner=refine(c)
          if(valid(winner))return winner
          retries++
          if(winner===c)continue
        }
        if(valid(c))return c
      }
      return fail(full.some(Boolean)?'指定方向和半区内没有找到整条可用的干地':parallel?'保留并排间距后未找到能放下整组道路的干地':
        '保持路宽且最多缩短 '+Number((limit*100).toFixed(2))+'% 时未找到合适的干地')
    }
    const chosen=find()
    roads.forEach((r,i)=>result.points.set(r.node.id,source[i].map(p=>localXZ(r.node,shift(p,chosen)))))
    const round=(x:number)=>Number(x.toFixed(2))
    result.notes.push(label+' 避开水面，中心平移 '+round(Math.hypot(chosen.x,chosen.z))+
      ' 米（X '+round(chosen.x)+'、Z '+round(chosen.z)+'），缩短 '+round((1-chosen.scale)*100)+'%，路宽不变。')
  }
  return result
}
