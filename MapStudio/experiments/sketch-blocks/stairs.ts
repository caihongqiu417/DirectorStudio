import {add,check,dot,place,type Recipe} from '../../sdk/assembly-query.js'
import {bounds,deg,dist,edgeDistance,inside,mid,nodeSchema,v3,
  type Node,type XZ,type XYZ} from '../../sdk/index.js'
import {cross,left,sub,unit} from './pitches.js'
import {massLevels,type Layer,type Access} from './mass.js'
import type {Roof} from './roof.js'

export type Flight={
  id:number,parent:number,mode:'straight'|'turn',access:Access,
  lower:XZ[],upper:XZ[],path:XZ[],floor:number,top:number,
  step:number,going:number,n:number,width:number,run:number,cut:number,
  u:XZ,at:(x:number,z:number)=>XZ
}
const near=(p:XZ,loop:XZ[])=>inside(p,loop)||edgeDistance(p,loop)<1e-6
const edges=(q:XZ[])=>q.map((a,i)=>[a,q[(i+1)%q.length]] as const)
function intersects(a:XZ,b:XZ,c:XZ,d:XZ){
  return cross(sub(b,a),sub(c,a))*cross(sub(b,a),sub(d,a))<0&&
    cross(sub(d,c),sub(a,c))*cross(sub(d,c),sub(b,c))<0
}
function hits(a:XZ[],b:XZ[],gap:number){
  return a.some(q=>near(q,b)||edgeDistance(q,b)<gap)||
    b.some(q=>near(q,a)||edgeDistance(q,a)<gap)||
    edges(a).some(([p,q])=>edges(b).some(([x,y])=>intersects(p,q,x,y)))
}
function fits(box:XZ[],area:XZ[],gap:number){
  return box.every(q=>inside(q,area)&&edgeDistance(q,area)>gap)&&
    !area.some(q=>near(q,box)||edgeDistance(q,box)<gap)&&
    !edges(box).some(([p,q])=>edges(area).some(([x,y])=>intersects(p,q,x,y)))
}
function doorSites(r:Recipe){
  const s=r.sketch
  return r.parameters.openings.map(d=>{
    const i=s.keys.indexOf(d.edge)
    return mid(s.points[i],s.points[(i+1)%s.points.length],d.t)
  })
}
function orient(points:XZ[]){
  const result:XZ[]=[]
  for(const [a,b] of edges(points).sort(([a,b],[c,d])=>dist(c,d)-dist(a,b))){
    const u=unit(a,b)
    if(!result.some(v=>Math.abs(dot(v,u))>.999))result.push(u)
  }
  return result.slice(0,12).flatMap(([x,z])=>[[x,z],[-x,-z]] as XZ[])
}
// Positions depend only on metre geometry and the plan's local frame.
// Keep room for a head below the first uncut portion of a straight flight.
function layOut(r:Recipe,spec:Roof,layer:Layer,parent:Layer,prior:Flight[]){
  const opt=spec.masses![layer.id-1],height=layer.bottom-parent.bottom
  check(height>=2.05&&layer.height>=2.05,'上楼需要下层和上层各留至少 2.05 米层高。')
  const doors=parent.id?[]:doorSites(r)
  const arrival=prior.find(f=>f.id===parent.id)
  const occupied=prior.filter(f=>f.parent===parent.id).map(f=>f.lower)
  if(arrival)occupied.push(arrival.upper)
  const choices:{plan:Flight,score:number}[]=[]
  const directions=orient(layer.points)
  const samples=(range:number)=>range<.01?[0]:[0,-.47,.47,-.24,.24].map(v=>range*v)
  for(const [width,going,maxRise] of [[1.10,.27,.20],[.96,.24,.215],[.88,.22,.23]]){
    for(const turn of [false,true]){
      if(opt.stairs==='turn'&&!turn||opt.stairs==='straight'&&turn)continue
      const count=turn?Math.ceil(height/(2*maxRise))*2:Math.ceil(height/maxRise)
      const n=turn?count/2:count,step=height/count,run=n*going
      const total=turn?2*width:width,end=turn?run+width:run
      const cut=turn?0:Math.max(0,Math.floor((height-1.98)/step)-2)*going
      const lo=turn?-.82:cut,hi=turn?end:end+.82
      for(const u of directions){
        const v=left(u)
        const box=bounds(layer.points.map((p):XZ=>[dot(p,u),dot(p,v)]))
        const span=box.width-(hi-lo)-.42,gap=box.depth-total-.42
        if(span<0||gap<0)continue
        for(const dx of samples(span))for(const dz of samples(gap)){
          const anchor=add(add([0,0],u,box.center[0]-(lo+hi)/2+dx),v,box.center[1]+dz)
          const at=(x:number,z:number)=>add(add(anchor,u,x),v,z)
          const rectangle=(l:number,h:number,w=total/2)=>[at(l,-w),at(h,-w),at(h,w),at(l,w)]
          const upper=rectangle(lo,hi),lower=rectangle(-.8,end)
          if(!fits(upper,layer.points,.186)||!fits(lower,parent.points,parent.id?.18:r.parameters.thickness/2+.03))continue
          if(occupied.some(o=>hits(lower,o,.10)))continue
          if(!parent.id&&spec.holes?.some(h=>hits(lower,h,r.parameters.thickness/2+.39)))continue
          const body=rectangle(0,end)
          if(doors.some(p=>edgeDistance(p,body)<1.5))continue
          const path=turn?[at(-.56,-width/2),at(run+width/2,-width/2),at(run+width/2,width/2),at(-.58,width/2)]:
            [at(-.56,0),at(run+.58,0)]
          const start=path[0],exit=path.at(-1)!
          if(edgeDistance(start,parent.points)<.57||edgeDistance(exit,layer.points)<.54)continue
          const access={id:layer.id,opening:rectangle(cut,end)}
          const plan:Flight={id:layer.id,parent:parent.id,mode:turn?'turn':'straight',access,lower:body,upper:access.opening,
            path,floor:parent.bottom,top:layer.bottom,step,going,n,width,run,cut,u,at}
          // Prefer a clear approach from an existing doorway or the foot
          // landing below. Penalise a path that doubles back into a run.
          const origins=arrival?[arrival.path.at(-1)!]:doors
          const walk=origins.length?Math.min(...origins.map(q=>dist(q,start)+
            (edges(body).some(([a,b])=>intersects(a,b,q,start))?12:0))):0
          const score=walk+(turn?1:0)-Math.abs(dz)*.27-Math.abs(dx)*.09
          choices.push({plan,score})
        }
      }
    }
    if(choices.length)break
  }
  check(choices.length,'第 '+layer.id+' 块上层放不下楼梯。请拉长或加宽轮廓，避开门口、内院和已有梯井。')
  const sorted=choices.sort((a,b)=>a.score-b.score)
  const distinct:typeof sorted=[]
  for(const c of sorted)if(!distinct.some(x=>x.plan.mode===c.plan.mode&&
    dist(x.plan.path[0],c.plan.path[0])<.6&&dist(x.plan.path.at(-1)!,c.plan.path.at(-1)!)<.6))distinct.push(c)
  return distinct[(opt.variant??0)%distinct.length].plan
}
export function stairPlan(r:Recipe,spec:Roof){
  const masses=spec.masses??[],flights:Flight[]=[]
  if(!masses.some(m=>m.stairs))return flights
  check(r.parameters.kind==='wall','请先选择能进入的围墙。')
  const levels=massLevels(r,spec,masses,spec.holes)
  for(const layer of levels.slice(1).sort((a,b)=>a.bottom-b.bottom||a.id-b.id)){
    if(!masses[layer.id-1].stairs)continue
    check(!layer.parent||masses[layer.parent-1].stairs,'请先给下面一层加楼梯。')
    flights.push(layOut(r,spec,layer,levels[layer.parent],flights))
  }
  return flights
}

export function stairParts(r:Recipe,f:Flight){
  const nodes:Node[]=[],{step,going,n,width:w,run,top,at}=f,turn=f.mode==='turn'
  const prefix=r.id+'_roof_',round=(x:number)=>+x.toFixed(8)
  const yaw=r.sketch.yaw-Math.atan2(f.u[1],f.u[0])/deg
  function box(role:'tread'|'guard'|'trim',name:string,x:number,z:number,y:number,
    length:number,depth:number,height:number,roll=0){
    nodes.push(nodeSchema.parse({
      id:prefix+role+f.id+'_'+nodes.length,name,snap:'absolute',
      position:v3(place(r.sketch,at(x,z)),y).map(round),rotation:[0,round(yaw),round(roll)],
      body:{kind:'shape',shape:'box',width:round(length),height:round(height),depth:round(depth),
        surface:role==='tread'?'wood':role==='trim'?'board':'metal'}
    }))
  }
  // Steps are the visible, walkable solids. The low landing is the room floor.
  for(let j=0;j<(turn?2:1);j++){
    const z=turn?(j?1:-1)*w/2:0
    for(let i=0;i<n;i++){
      const x=going*(i+.5),y=f.floor+step*(j?2*n-i:i+1)
      box('tread','踏步',x,z,y-step,going,w,step)
    }
    for(const side of [-1,1]){
      const edge=z+side*(w/2-.022)
      for(let k=0;k<n;k++){
        const x=(k+.5)*going,y=f.floor+step*(j?2*n-k:k+1)
        box('guard','栏杆立柱',x,edge,y-.04,.037,.044,.92)
      }
      const angle=Math.atan2((j?-1:1)*step,going)
      const y=f.floor+(j?1.5:.5)*step*n+step/2+.83
      box('guard','扶手',run/2,edge,y,run/Math.cos(angle),.068,.075,angle/deg)
      // A rolled stringer reaches the underside of each tread rather
      // than relying on point contacts between consecutive boxes.
      const trim=!j?going*.96:0
      const x=(run+trim)/2,topY=f.floor+(j?2*n-x/going:x/going)*step-step*.75
      box('guard','梯梁',x+.15*Math.sin(angle),edge*.94,topY-.15*Math.cos(angle),
        (run-trim)/Math.cos(angle),.085,.15,angle/deg)
    }
  }
  if(turn)box('tread','转身平台',run+w/2,0,f.floor+step*n-.15,w,w*2,.15)
  const half=turn?w:w/2,end=turn?run+w:run
  const rail=(x:number,z:number,len:number,other:boolean,y:number)=>{
    const count=Math.max(1,Math.ceil(len/.20))
    for(let i=0;i<=count;i++){
      const t=len*(i/count-.5)
      box('guard','护栏立柱',other?x:x+t,other?z+t:z,y,.034,.034,.91)
    }
    box('guard','护栏横档',x,z,y+.12,other?.04:len,other?len:.04,.035)
    box('trim','栏顶',x,z,y+.89,other?.074:len+.06,other?len+.06:.074,.066)
  }
  // Keep the two open ends clear of collision volumes. Balusters are
  // close enough to stop the SDK's radius without a hidden wall.
  for(const sign of [-1,1]){
    rail((f.cut+end)/2,sign*half,end-f.cut,false,top)
  }
  rail(f.cut,turn?-w/2:0,w,true,top)
  if(turn){
    rail(end,0,2*w,true,top)
    const y=f.floor+step*n
    rail(end-.025,0,2*w-.05,true,y)
    for(const sign of [-1,1]){
      rail(run+w/2,sign*(w-.025),w-.05,false,y)
      for(const x of [run+.07,end-.07])
        box('guard','平台支柱',x,sign*(w-.085),f.floor,.11,.11,step*n-.14)
    }
  }
  // The curb fixes the upper balusters to the edge of the slab and keeps
  // the stair opening legible when the rest of the building is hidden.
  for(const sign of [-1,1])
    box('guard','梯口压条',(f.cut+end)/2,sign*half,top,end-f.cut,.065,.065)
  box('guard','梯口压条',f.cut,turn?-w/2:0,top,.065,w,.065)
  if(turn)box('guard','梯口压条',end,0,top,.065,2*w,.065)
  return nodes
}
export const stairLine=(r:Recipe,f:Flight):XYZ[]=>f.path.map((q,i)=>v3(place(r.sketch,q),i===0?f.floor:i===f.path.length-1?f.top:(f.top+f.floor)/2))
