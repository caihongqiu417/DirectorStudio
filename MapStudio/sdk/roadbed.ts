import type {Ground,Road} from './land.js'
import type {XZ} from './model.js'
import {clamp,dist,dist2,ease,edgeDistance,horizontal,inside,lerp,mid} from './geometry.js'
import {boundary,touches} from './corridor.js'
import {crossings} from './network.js'
import {bankBlend,checkShore} from './road-shore.js'
import {fitProfile,type Station} from './profile-fit.js'

/** Heights and vertical changes in metres. Grades are absolute rise/run.
 * The first three values refer to the centre line. peakCross measures
 * either half of a section, so a symmetric crown cannot hide a steep bank. */
export interface RoadbedReport {
  maxCut:number
  maxFill:number
  peakGrade:number
  edgeCut:number
  edgeFill:number
  peakCross:number
  maxSideSlope:number
}
export interface Roadbeds {
  height(p:XZ,source:number):number
  reports:Map<string,RoadbedReport>
}
type Height=(p:XZ)=>number
type Profile={
  road:Road,limit:number,pitch:number,radius:number,shoulder:number
  rows:Station[],points:XZ[],level:Uint8Array,y:number[]
}

function pin(row:Station,y:number,reason:string,name:string){
  if(y<row.low-1e-7||y>row.high+1e-7)
    throw Error('「'+name+'」的'+(row.reason??'水面')+'与'+reason+'高度冲突，请移动交汇点或调整路线。')
  row.low=row.high=y
  row.reason??=reason
}

/** Test the swept width against author-drawn boundaries, including features
 * thinner than either sampling pitch. The global lake is a height test. */
function checkCorridor(profile:Profile,ground:Ground){
  const {road,radius}=profile,{points}=road.curve,name=road.node.name
  const work={edges:0,error:'「'+name+'」周围的水域或保护区轮廓过于复杂，请简化轮廓或分段整平。'}
  function crosses(obstacle:ReturnType<typeof boundary>){
    if(obstacle.closed&&inside(points[0],obstacle.points))return true
    // At exactly one full transition width, the boundary weight is zero.
    const support=radius+bankBlend-1e-7
    for(let i=1;i<points.length;i++)if(touches(points[i-1],points[i],obstacle,support,work))return true
    return false
  }
  for(const m of ground.masks){
    const mode=m.patch.mode
    if((mode==='protect'||mode==='water')&&crosses(boundary(m.points))){
      if(mode==='protect')throw Error('「'+name+'」碰到保护区，请调整路线或缩小路宽。')
      throw Error('「'+name+'」碰到水域，请移到岸上或改用桥。')
    }
  }
  for(const r of ground.roads.values()){
    if(r.node.visible&&r.route.use==='river'&&crosses(boundary(r.curve.points,r.width/2,false)))
      throw Error('「'+name+'」碰到河道，请移到岸上或改用桥。')
  }
}

/** Sample the terrain before foundations to avoid treating the side of
 * a building pad as a desirable vertical curve. The pad itself is fixed.
 * A 0.5 m guard covers the space between adjacent sampled sections. */
function sample(profile:Profile,ground:Ground,bare:Height,base:Height){
  const {road,rows,pitch,radius,level}=profile
  const {curve,node}=road,n=level.length
  const across=Math.max(8,Math.ceil(road.width/.8)*2)
  if(dist2(curve.points[0],curve.points.at(-1)!)<1e-12){
    // The nearest segment at a closed join can belong to either end.
    // Both ends share the original elevation and a horizontal tangent.
    const count=Math.min(n,Math.ceil(radius/pitch)+1)
    level.fill(1,0,count)
    level.fill(1,n-count)
  }
  for(let i=0;i<=n;i++){
    const {point,right}=curve.at(i/n)
    profile.points.push(point)
    const row:Station={target:0,low:-Infinity,high:Infinity}
    rows.push(row)
    let total=0
    for(let k=0;k<=across;k++){
      const offset=(2*k/across-1)*radius
      const q:XZ=[point[0]+right[0]*offset,point[1]+right[1]*offset]
      const y=bare(q),water=ground.waterAt(q)
      if(water!==null){
        if(y<water-1e-6)throw Error('「'+node.name+'」的路面进入水域，请移到岸上或改用桥。')
        row.low=Math.max(row.low,water)
      }
      total+=y*(k===0||k===across?.5:1)
      for(const pad of ground.pads){
        if(dist2(q,horizontal(pad.n.position))>(pad.r+.5)**2)continue
        if(pad.gap(q)<=.5)pin(row,pad.y,'建筑地基',node.name)
      }
    }
    row.target=total/across
    if(i===0||i===n)pin(row,base(point),'端点',node.name)

    // Where a tight inside offset projects back to another station, use
    // a single level over that interval. Do not connect remote hairpins.
    for(const sign of [-1,1]){
      const q:XZ=[point[0]+right[0]*sign*radius,point[1]+right[1]*sign*radius]
      const j=curve.nearest(q).t*n
      if(Math.abs(j-i)*pitch<=.18||Math.abs(j-i)*pitch>3*road.width)continue
      level.fill(1,Math.max(0,Math.floor(Math.min(i,j)+1e-7)-1),Math.min(n,Math.ceil(Math.max(i,j)-1e-7)+1))
    }
  }
}

/** Same-level junctions share one elevation through the overlap. Use the
 * original ground at the crossing, including where only one road opts in.
 * Bridge and stair interiors never take part in the earthwork. */
function junctions(ground:Ground,profiles:Map<Road,Profile>,base:Height){
  const roads=ground.decks.filter(r=>r.route.use==='road'&&r.node.snap==='surface'&&!r.route.height&&!r.node.position[1])
  function lock(road:Road,t:number,other:Road,y:number){
    const f=profiles.get(road)
    if(!f)return
    const {rows,pitch,level}=f
    const start=Math.round(t*level.length)
    for(const dir of [1,-1]){
      for(let i=start;i>=0&&i<rows.length;i+=dir){
        const p=road.curve.at(i/level.length).point
        const radius=(road.width+other.width)/2+.15
        if(road===other?Math.abs(i-t*level.length)*pitch>radius+1e-7:other.curve.nearest(p).distance>radius+1e-7)break
        pin(rows[i],y,'路口',road.node.name)
      }
    }
  }
  for(const {a,b,ta,tb} of crossings(roads)){
    if(!profiles.has(a)&&!profiles.has(b))continue
    // A closed loop already has coincident end pins.
    if(a===b&&Math.abs(ta-tb)>1-1e-8)continue
    const y=base(mid(a.curve.at(ta).point,b.curve.at(tb).point))
    lock(a,ta,b,y)
    lock(b,tb,a,y)
  }
  for(const deck of ground.decks){
    if(deck.route.use==='road'||deck.node.snap!=='surface')continue
    for(const p of [deck.curve.points[0],deck.curve.points.at(-1)!]){
      for(const f of profiles.values()){
        const hit=f.road.curve.nearest(p)
        if(hit.distance>f.radius+f.shoulder)continue
        const index=hit.t*f.level.length
        for(const i of [Math.floor(index),Math.ceil(index)])pin(f.rows[i],base(p),'桥梯接点',f.road.node.name)
      }
    }
  }
}

function elevation(profile:Profile,t:number){
  const {y}=profile,u=clamp(t)*(y.length-1),i=Math.min(y.length-2,Math.floor(u))
  return lerp(y[i],y[i+1],u-i)
}

/** Bucket only the corridor touched by a road, not the full bounding box
 * of a loop. Height calls during terrain tessellation need no new search
 * structure and untouched tiles return their input immediately. */
function index(profiles:Map<Road,Profile>,span:number){
  let cell=Math.max(8,span/48)
  for(const f of profiles.values())cell=Math.max(cell,f.radius+f.shoulder)
  const tiles=new Map<number,Map<number,Map<Profile,number[]>>>()
  for(const f of profiles.values()){
    const reach=Math.hypot(f.radius+f.shoulder,f.shoulder*1.5)+f.pitch
    for(let i=0;i<f.points.length;i++){
      const [px,pz]=f.points[i]
      const x0=Math.floor((px-reach)/cell),x1=Math.floor((px+reach)/cell)
      const z0=Math.floor((pz-reach)/cell),z1=Math.floor((pz+reach)/cell)
      for(let x=x0;x<=x1;x++){
        let col=tiles.get(x)
        if(!col)tiles.set(x,col=new Map())
        for(let z=z0;z<=z1;z++){
          let bin=col.get(z)
          if(!bin)col.set(z,bin=new Map())
          let samples=bin.get(f)
          if(!samples)bin.set(f,samples=[])
          samples.push(i)
        }
      }
    }
  }
  return (p:XZ)=>tiles.get(Math.floor(p[0]/cell))?.get(Math.floor(p[1]/cell))
}

/** A sharp bend has two equally near stations on the inside bisector.
 * Outside the kerb, mix elevations by distance so the first segment in
 * the file cannot decide the bank height or introduce a vertical seam. */
function bankTarget(f:Profile,indices:number[],p:XZ,distance:number,gap:number,centre:number){
  if(gap<=.34)return centre
  const reach=Math.max(.75,1.5*gap)**2
  let total=0,sum=0
  for(const i of indices){
    const w=1-(dist2(p,f.points[i])-distance*distance)/reach
    if(w<=0)continue
    total+=w*w*w
    sum+=f.y[i]*w*w*w
  }
  return total?lerp(centre,sum/total,ease(.34,.70,gap)):centre
}

/** A shared height field supplies both asphalt and surrounding ground.
 * Feather from the formed cross section towards the far slope. Near a pad
 * prefer its bearing plane and preserve every point inside the foundation. */
function surface(ground:Ground,profiles:Map<Road,Profile>):Roadbeds['height']{
  const nearby=index(profiles,ground.world.terrain.span)
  const protectedAreas=ground.masks.filter(m=>m.patch.mode==='protect')
  const untouched=ground.decks.filter(r=>!profiles.has(r)&&r.node.snap==='surface')
  return (p,source)=>{
    const local=nearby(p)
    if(!local)return source
    let gapToPad=Infinity,padHeight=0
    for(const pad of ground.pads){
      const gap=pad.gap(p)
      if(gap<=1e-8)return source
      if(gap<gapToPad){gapToPad=gap;padHeight=pad.y}
    }
    let clearance=Infinity
    for(const mask of protectedAreas){
      if(mask.weight(p)>0)return source
      clearance=Math.min(clearance,edgeDistance(p,mask.points))
    }
    const water=ground.waterAt(p)
    if(water!==null&&source<water)return source
    let nearest=Infinity,core=0,sum=0,weight=0,influence=0,edge=Infinity
    for(const [f,indices] of local){
      const {curve}=f.road,hit=curve.nearest(p)
      const gap=hit.distance-f.radius
      if(gap>=f.shoulder)continue
      const centre=elevation(f,hit.t)
      if(gap<=1e-8){
        if(hit.distance<nearest){nearest=hit.distance;core=centre}
        continue
      }
      if(nearest<Infinity)continue
      const target=bankTarget(f,indices,p,hit.distance,gap,centre)
      const fraction=gap/f.shoulder
      edge=Math.min(edge,gap)
      // Sample the original slope at this point. A ray to the far edge
      // jumps across the medial axis of a bend when its nearest arm changes.
      // Ease into an initial 70% bank, then release to natural terrain.
      // Keep a short, level bearing strip beneath the kerb. Without it
      // the first terrain triangle can cut through the visible pavement.
      const bearing=.24+.10*ease(.25,1.25,gapToPad)
      const run=Math.max(0,gap-bearing)
      const rise=.70*run
      const retreat=rise/Math.hypot(rise,source-target,1e-9)
      const slope=lerp(target,source,lerp(retreat,1,ease(.25,1,fraction)))
      const towards=run/(run+gapToPad)
      const tie=lerp(target,padHeight,.65*towards+.35*ease(0,1,towards))
      const desired=lerp(slope,tie,1-ease(.05,f.shoulder,gapToPad))
      const strength=1-ease(.75,1,fraction)
      const w=strength/(gap*gap)
      sum+=w*desired;weight+=w
      influence=Math.max(influence,strength)
    }
    if(nearest<Infinity)return core
    if(!weight)return source
    for(const r of untouched){
      if(r.route.use==='road')clearance=Math.min(clearance,r.curve.nearest(p).distance-r.width/2)
      else clearance=Math.min(clearance,dist(p,r.curve.points[0]),dist(p,r.curve.points.at(-1)!))
    }
    // Leave submerged ground untouched and fade continuously at the shore.
    // Keep the formed bed continuous where an ungraded street meets it.
    if(water!==null)clearance=Math.min(clearance,(source-water)*3)
    const fade=lerp(1,ease(0,1,clearance),ease(0,bankBlend,edge))
    const y=lerp(source,sum/weight,influence*fade)
    return water===null?y:Math.max(water,y)
  }
}

/** Check the resulting field as queried by hosts, not just the fitted knots.
 * Longitudinal stations are at most 125 mm apart. Outer slopes use 250 mm
 * probes outside both edges every half metre, ending at the shoulder. */
function survey(f:Profile,height:Height,base:Height):RoadbedReport{
  const {road,radius,y,pitch,shoulder,limit}=f
  const {curve}=road,n=Math.ceil(curve.length/.125)
  const out:RoadbedReport={maxCut:0,maxFill:0,peakGrade:0,edgeCut:0,edgeFill:0,peakCross:0,maxSideSlope:0}
  for(let i=1;i<y.length;i++)out.peakGrade=Math.max(out.peakGrade,Math.abs(y[i]-y[i-1])/pitch)
  let previous=0
  for(let i=0;i<=n;i++){
    const {point:p,right}=curve.at(i/n)
    const z=height(p),change=z-base(p)
    out.maxCut=Math.max(out.maxCut,-change)
    out.maxFill=Math.max(out.maxFill,change)
    if(i)out.peakGrade=Math.max(out.peakGrade,Math.abs(z-previous)*n/curve.length)
    previous=z
    for(const sign of [-1,1]){
      const point=(ds:number):XZ=>[p[0]+right[0]*sign*(radius+ds),p[1]+right[1]*sign*(radius+ds)]
      const edge=point(0),at=height(edge),dy=at-base(edge)
      out.edgeCut=Math.max(out.edgeCut,-dy)
      out.edgeFill=Math.max(out.edgeFill,dy)
      out.peakCross=Math.max(out.peakCross,Math.abs(at-z)/radius)
      if(i%4!==0&&(n-i)%4!==0)continue
      let last=at
      for(let d=.25;d<=shoulder;d+=.25){
        const current=height(point(d))
        out.maxSideSlope=Math.max(out.maxSideSlope,Math.abs(current-last)/.25)
        last=current
      }
    }
  }
  if(out.peakGrade>limit+1e-6)
    throw Error('「'+road.node.name+'」在地基或交汇处无法保持限坡，请移开障碍、拉开弯道或改线。')
  return out
}

export function fitRoadbeds(ground:Ground,bare:Height,base:Height):Roadbeds{
  const profiles=new Map<Road,Profile>(),reports=new Map<string,RoadbedReport>()
  let workload=0
  for(const road of ground.decks){
    const {route,node,curve,width}=road,limit=route.gradeLimit
    if(!node.visible||route.use!=='road'||limit===undefined)continue
    if(node.snap!=='surface'||node.position[1]||route.height)
      throw Error('「'+node.name+'」整坡需要零偏移的贴地道路，请恢复贴地或关闭整坡。')
    const n=Math.max(1,Math.ceil(curve.length/.5))
    workload+=n*Math.max(8,Math.ceil(width/.8)*2)
    if(!(curve.length>0)||workload>1_500_000)
      throw Error('「'+node.name+'」整坡采样范围不合适，请检查长度、宽度或分段处理。')
    const profile:Profile={road,limit,pitch:curve.length/n,radius:width/2,shoulder:clamp(width+.4,2.4,12),
      rows:[],points:[],level:new Uint8Array(n),y:[]}
    checkCorridor(profile,ground)
    sample(profile,ground,bare,base)
    if(ground.world.terrain.water!==null)
      checkShore(curve,profile.radius,ground.world.terrain.water,base,node.name,ground.masks)
    profiles.set(road,profile)
  }
  if(!profiles.size)return {height:(_,source)=>source,reports}
  junctions(ground,profiles,base)
  for(const f of profiles.values())f.y=fitProfile(f.road.node.name,f.rows,f.pitch,f.limit,f.level,f.road.node.id)
  const height=surface(ground,profiles)
  for(const f of profiles.values())reports.set(f.road.node.id,survey(f,p=>height(p,base(p)),base))
  return {height,reports}
}
