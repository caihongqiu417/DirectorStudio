// Engine independent. Metres, Y up, +Z is the front of a facility. Distances on a belt
// include the actual sloped length. A transfer table stays horizontal at each turn.
import {z} from 'zod'
const n=z.number().finite().min(-10000).max(10000), positive=n.positive()
const v=z.tuple([n,n,n])
const id=z.string().regex(/^[a-zA-Z][a-zA-Z_0-9-]{0,40}$/)
export const graphSchema=z.strictObject({
  version:z.literal('transport/1'),
  stations:z.array(z.strictObject({id,model:id,name:z.string().min(1).max(64),at:v,yaw:n,
    width:positive,depth:positive,height:positive,
    port:z.strictObject({role:z.enum(['in','out']),width:positive,height:positive,deck:positive})
  })).max(100),
  links:z.array(z.strictObject({id,from:id,to:id,via:z.array(v).max(64)})).max(100)
})
export type Graph=z.infer<typeof graphSchema>
export type Station=Graph['stations'][number]
export type Link=Graph['links'][number]
export type V=[number,number,number]
export type Rules={width:number,turn:number,under:number,lip:number,cargo:[number,number,number],
  speed:number,spacing:number,maxGrade:number,minGap:number}
export type Segment={a:V,b:V,len:number,run:number,yaw:number,pitch:number}
export type Obstacle={id:string,center:[number,number],half:[number,number],yaw:number,low:number,high:number}
const rad=Math.PI/180
const lerp=(x:number,y:number,t:number)=>x+(y-x)*t
export function mix(a:V,b:V,t:number):V{return [lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)]}
export function port(s:Station):V {
  const [x,y,z]=s.at
  return [x+Math.sin(s.yaw*rad)*s.depth/2,y+s.port.deck,z+Math.cos(s.yaw*rad)*s.depth/2]
}
export function segment(a:V,b:V):Segment {
  const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],run=Math.hypot(dx,dz)
  return {a,b,len:Math.hypot(run,dy),run,yaw:Math.atan2(dx,dz)/rad,pitch:-Math.atan2(dy,run)/rad}
}
export function route(g:Graph,l:Link,r:Rules){
  const find=(id:string)=>{const s=g.stations.find(s=>s.id===id);if(!s)throw Error('找不到端口 '+id);return s}
  const source=find(l.from),sink=find(l.to)
  if(source.port.role!=='out'||sink.port.role!=='in')throw Error('要从出货口接到收货口')
  const points=[port(source),...l.via,port(sink)]
  const trace:Segment[]=[],spans:Segment[]=[]
  for(let i=0;i<points.length-1;i++){
    const a=points[i],b=points[i+1],s=segment(a,b)
    const head=i?r.turn:0,tail=i<points.length-2?r.turn:0
    if(s.run<head+tail+.5)throw Error('转台距离过近，请拉开折点')
    const start=mix(a,b,head/s.run),end=mix(a,b,1-tail/s.run)
    start[1]=a[1];end[1]=b[1]
    if(head)trace.push(segment(a,start))
    const span=segment(start,end)
    spans.push(span);trace.push(span)
    if(tail)trace.push(segment(end,b))
  }
  return {link:l,source,sink,points,trace,spans,length:trace.reduce((n,s)=>n+s.len,0)}
}
export type Route=ReturnType<typeof route>
export function sample(route:Route,d:number){
  for(const s of route.trace){
    if(d<=s.len)return {at:mix(s.a,s.b,Math.max(0,d)/s.len),yaw:s.yaw,pitch:s.pitch}
    d-=s.len
  }
  const s=route.trace.at(-1)!
  return {at:s.b,yaw:s.yaw,pitch:s.pitch}
}
export function shipment(line:Route,r:Rules,seconds:number,count:number){
  const items=[],distance=Math.max(0,seconds)*r.speed
  let delivered=0
  for(let i=0;i<count;i++){
    const d=distance-i*r.spacing
    if(d>=line.length)delivered++
    else if(d>=0){
      const pose=sample(line,d)
      // Follow the two edges of the pallet over grade breaks. Rotate on the
      // horizontal transfer plate, keeping the load inside the circular lip.
      const half=r.cargo[2]/2
      const back=sample(line,d-half),front=sample(line,d+half)
      if(back.pitch!==front.pitch){
        pose.pitch=segment(back.at,front.at).pitch
        pose.at[1]=Math.max(pose.at[1],(back.at[1]+front.at[1])/2)
      }
      if(back.yaw!==front.yaw){
        const from=segment(back.at,pose.at).run
        const to=segment(pose.at,front.at).run
        const delta=(front.yaw-back.yaw+540)%360-180
        pose.yaw=back.yaw+delta*to/Math.max(1e-7,from+to)
      }
      items.push({index:i,d,...pose})
    }
  }
  return {items,delivered}
}
// Intersect two swept horizontal discs. The remaining parameter polygon encodes
// simultaneous vertical overlap. For axis-aligned turns the L-infinity envelope
// is conservative at outside corners. All tests use continuous segment intervals.
type P=[number,number]
function clip(poly:P[],value:(p:P)=>number){
  const result:P[]=[]
  poly.forEach((a,i)=>{
    const b=poly[(i+1)%poly.length],fa=value(a),fb=value(b)
    if(fa>=0)result.push(a)
    if((fa>=0)!==(fb>=0))result.push([lerp(a[0],b[0],fa/(fa-fb)),lerp(a[1],b[1],fa/(fa-fb))])
  })
  return result
}
export function crossing(s:Segment,t:Segment,r:Rules){
  let poly:P[]=[[0,0],[0,1],[1,1],[1,0]]
  const delta=(k:number,[u,v]:P)=>lerp(s.a[k],s.b[k],u)-lerp(t.a[k],t.b[k],v)
  for(const k of [0,2])for(const sign of [-1,1])poly=clip(poly,p=>r.width-sign*delta(k,p))
  if(!poly.length)return undefined
  const heights=poly.map(p=>delta(1,p))
  const gap=Math.max(0,Math.min(...heights),-Math.max(...heights))-r.under-r.cargo[1]
  return {gap,blocked:gap<r.minGap}
}
function touches(s:Segment,ob:Obstacle,w:number,under:number,above:number){
  let lo=0,hi=1
  const sn=Math.sin(ob.yaw*rad),cs=Math.cos(ob.yaw*rad)
  const local=([x,y,z]:V)=>[(x-ob.center[0])*cs-(z-ob.center[1])*sn,y,(x-ob.center[0])*sn+(z-ob.center[1])*cs]
  const a=local(s.a),b=local(s.b)
  const half=[ob.half[0]+w,0,ob.half[1]+w]
  for(let k=0;k<3;k++){
    const min=k===1?ob.low-above:-half[k],max=k===1?ob.high+under:half[k],d=b[k]-a[k]
    if(Math.abs(d)<1e-8){if(a[k]<=min||a[k]>=max)return false;continue}
    const h=(min-a[k])/d,j=(max-a[k])/d
    lo=Math.max(lo,Math.min(h,j));hi=Math.min(hi,Math.max(h,j))
  }
  return lo<hi
}
export function audit(input:Graph,r:Rules,ground:(x:number,z:number)=>number=()=>0,obstacles:Obstacle[]=[]){
  const g=graphSchema.parse(input),issues=new Set<string>(),used=new Set<string>()
  const add=(x:string)=>issues.add(x)
  if(new Set([...g.stations,...g.links].map(o=>o.id)).size!==g.stations.length+g.links.length)add('编号重复')
  if(r.width<r.cargo[0]+2*r.lip||r.turn<r.width/2||r.spacing<Math.hypot(r.cargo[0],r.cargo[2])||r.speed<=0)
    add('带宽、转台、货距或速度无效')
  const doors=g.stations.map(s=>{
    const side=(s.port.width-r.width)/2,head=s.port.height-s.port.deck-r.cargo[1]
    if(side<r.minGap||head<r.minGap||s.port.deck<r.under||s.port.width>s.width||s.port.height>s.height)add(s.name+' 门洞净空不足')
    const p=port(s)
    for(const ob of obstacles){
      if(touches(segment(s.at,p),ob,r.width/2,0,s.port.height))add(s.name+' 入口被挡住 '+ob.id)
    }
    return {id:s.id,side,head}
  })
  const routes=g.links.map(l=>route(g,l,r))
  const crossings:{a:string,b:string,gap:number,blocked:boolean}[]=[]
  let minBed=Infinity,maxGrade=0
  const checks:{s:Segment,line:string,i:number}[]=[]
  for(const line of routes){
    const {link,source,sink,spans,trace}=line
    for(const id of [link.from,link.to]){
      if(used.has(id))add('端口已连接 '+id)
      used.add(id)
    }
    if(Math.cos((spans[0].yaw-source.yaw)*rad)<.99999||Math.cos((spans.at(-1)!.yaw-sink.yaw)*rad)>-.99999)add('请从门口直进直出')
    spans.forEach((s,i)=>{
      if(i&&Math.abs(Math.cos((s.yaw-spans[i-1].yaw)*rad))>1e-6)add('方形转台需要直角转弯')
      const grade=Math.abs(s.b[1]-s.a[1])/s.run
      maxGrade=Math.max(grade,maxGrade)
      if(grade>r.maxGrade)add('坡度过大，请拉长坡段')
    })
    trace.forEach((s,i)=>{
      const steps=Math.ceil(s.run/.2)
      for(let j=0;j<=steps;j++){
        const [x,y,z]=mix(s.a,s.b,j/steps)
        for(const side of [-r.width/2,0,r.width/2]){
          const clearance=y-r.under-ground(x+Math.cos(s.yaw*rad)*side,z-Math.sin(s.yaw*rad)*side)
          minBed=Math.min(minBed,clearance)
          if(clearance<r.minGap)add('带底碰到地面，请抬高或绕开')
        }
      }
      for(const ob of obstacles)if(touches(s,ob,r.width/2+r.minGap,r.under,r.cargo[1]))add('沿线有障碍 '+ob.id)
      for(const st of g.stations){
        if(st.id===source.id&&i===0||st.id===sink.id&&i===trace.length-1)continue
        if(touches(s,{id:st.id,center:[st.at[0],st.at[2]],half:[st.width/2,st.depth/2],low:st.at[1],high:st.at[1]+st.height,yaw:st.yaw},r.width/2,r.under,r.cargo[1]))add('线路穿过设施 '+st.name)
      }
      for(const prior of checks){
        // Adjacent pieces share the same joint. Reject a distant approach even
        // within one route instead of exempting the whole link.
        if(prior.line===link.id&&trace.slice(prior.i+1,i).reduce((a,b)=>a+b.run,0)<=2*r.turn+.0001)continue
        const hit=crossing(prior.s,s,r)
        if(hit){crossings.push({a:prior.line,b:link.id,...hit});if(hit.blocked)add('输送线相交，净高不足')}
      }
      checks.push({s,line:link.id,i})
    })
  }
  return {issues:[...issues],doors,crossings,minBed:Number.isFinite(minBed)?minBed:null,maxGrade,routes}
}
