import {add,check,dot,place,spans,strip,type Recipe} from '../../sdk/assembly-query.js'
import {bounds,deg,dist,edgeDistance,inside,mid,nodeSchema,patternStations,polygonArea,rotate,v3,
  type Node,type Surface,type XZ} from '../../sdk/index.js'
import {cross,evalAt,left,planesFor,signed,sub,unit} from './pitches.js'

export type CurveRoof={kind:'dome'|'vault'|'swept'|'spire',pitch:number,eave:number,surface:'slate'|'terracotta'}
type Station={p:XZ,h:number}
type Panel={ring:XZ[],slope:XZ,h:(p:XZ)=>number}
const at=(p:XZ,h:number):Station=>({p,h})
const next=<T>(a:T[],i:number)=>a[(i+1)%a.length]
const eps=1e-8
const round=(x:number)=>+x.toFixed(8)

// The admissible apex lies in every inward edge half-plane, even on
// concave lots. The centroid of this convex kernel is winding-independent.
function apex(path:XZ[]){
  const box=bounds(path)
  const x=box.left,z=box.top,u=x+box.width,v=z+box.depth
  let shape:XZ[]=[[x,z],[u,z],[u,v],[x,v]]
  for(const [i,a] of path.entries()){
    const n=left(unit(a,next(path,i))),out:XZ[]=[]
    for(const [j,b] of shape.entries()){
      const c=next(shape,j),p=dot(n,sub(b,a)),q=dot(n,sub(c,a))
      if(p>=0)out.push(b)
      if((p<0)!==(q<0))out.push(mid(b,c,p/(p-q)))
    }
    shape=out
  }
  if(shape.length<3||polygonArea(shape)<=.002)return
  let weight=0,result:XZ=[0,0]
  for(const [i,a] of shape.entries()){
    const b=next(shape,i),w=cross(a,b)
    result=add(result,add(a,b),w)
    weight+=3*w
  }
  const c:XZ=[result[0]/weight,result[1]/weight]
  if(!path.every((a,i)=>cross(unit(a,next(path,i)),sub(c,a))>.045))return
  return c
}

// Find the narrowest enclosing strip. A cylinder runs along the strip,
// including through disjoint intervals cut by a deep recess.
function axisFor(path:XZ[]){
  return path.map((a,i)=>{
    const tangent=unit(a,next(path,i)),normal=left(tangent)
    const d=path.map(p=>dot(normal,p)),lo=Math.min(...d),hi=Math.max(...d)
    return {tangent,normal,center:(lo+hi)/2,span:(hi-lo)/2}
  }).reduce((best,x)=>x.span<best.span-1e-7?x:best)
}

// A truncated ellipse prevents a nearly vertical last panel at the rim.
// The half-span times tan(pitch) specifies the crown above the eave.
function arc(step:number,count:number){
  const a=1.29,t=step*a/count
  return {r:Math.sin(t)/Math.sin(a),y:(Math.cos(t)-Math.cos(a))/(1-Math.cos(a))}
}

function surfaces(path:XZ[],spec:CurveRoof){
  const panels:Panel[]=[],edges:[Station,Station][]=[]
  const {normal,tangent,center,span}=axisFor(path)
  const rise=span*Math.tan(spec.pitch*deg)*(spec.kind==='spire'?1.85:1)
  const panel=(...points:Station[])=>{
    const pts=points.filter(({p},i)=>dist(p,next(points,i).p)>eps)
    if(pts.length<3)return
    const [a,b]=pts,u=sub(b.p,a.p)
    const side=(v:Station)=>Math.abs(cross(u,sub(v.p,a.p)))
    const c=pts.slice(2).reduce((best,v)=>side(v)>side(best)?v:best),v=sub(c.p,a.p)
    const den=cross(u,v),p=b.h-a.h,q=c.h-a.h
    check(Math.abs(den)>1e-10,'转角过密，无法铺设曲面，请简化轮廓。')
    const slope:XZ=[(p*v[1]-q*u[1])/den,(q*u[0]-p*v[0])/den]
    const ring=pts.map(t=>t.p)
    const h=(x:XZ)=>a.h+dot(slope,sub(x,a.p))
    check(pts.every(v=>Math.abs(h(v.p)-v.h)<1e-5),'屋面板未贴合，请重新调整轮廓。')
    panels.push({ring,slope,h})
    for(const [i,s] of pts.entries())edges.push([s,next(pts,i)])
  }
  const rim:[Station,Station][]=[]
  // Clip each boundary edge to a band. On either cut line crossings
  // alternate between interior and exterior. Pair in lateral order and
  // trace the resulting loops. This keeps disconnected strips separate,
  // without slivers at every pair of nearly level contour vertices.
  function strips(outline:XZ[],d:(p:XZ)=>number,tangent:XZ,stations:number[],height:(x:number)=>number,trim:boolean){
    const ds=outline.map(d),lo=Math.min(...ds),hi=Math.max(...ds)
    const cuts=stations.filter(x=>x>lo+eps&&x<hi-eps).sort((a,b)=>a-b)
    for(let i=0;i<=cuts.length;i++){
      const a=cuts[i-1]??-Infinity,b=cuts[i]??Infinity
      const points=outline.slice(),links=new Map<number,number>()
      const lines:[number[],number[]]=[[],[]]
      for(let j=0;j<outline.length;j++){
        const k=(j+1)%outline.length,u=ds[j],v=ds[k]
        if(Math.max(u,v)<=a||Math.min(u,v)>=b)continue
        const clip=(index:number,x:number)=>{
          if(x>a&&x<b)return index
          const t=((x<a?a:b)-u)/(v-u),id=points.length
          points.push(mid(outline[j],outline[k],t))
          lines[x<a?0:1].push(id)
          return id
        }
        const from=clip(j,u),to=clip(k,v)
        links.set(from,to)
        if(trim)rim.push([at(points[from],height(d(points[from]))),at(points[to],height(d(points[to])))])
      }
      for(const line of lines){
        line.sort((j,k)=>dot(tangent,sub(points[j],points[k])))
        check(line.length%2===0,'曲面外沿没有闭合。')
        for(let j=0;j<line.length;j+=2){
          const l=line[j],r=line[j+1]
          check(links.has(l)!==links.has(r),'曲面边界发生了相交。')
          if(links.has(l))links.set(r,l)
          else links.set(l,r)
        }
      }
      while(links.size){
        const first=links.keys().next().value!
        let k=first
        const pts:Station[]=[]
        do{
          pts.push(at(points[k],height(d(points[k]))))
          const j=links.get(k)
          check(j!==undefined,'曲面外沿没有闭合。')
          links.delete(k)
          k=j
        }while(k!==first)
        panel(...pts)
      }
    }
  }
  function interpolant(knots:number[],profile:(x:number)=>number){
    const samples=knots.map(profile)
    return (x:number)=>{
      const i=knots.findIndex((t,k)=>k>0&&t>=x-eps)
      if(i<0)return samples.at(-1)!
      const t=(x-knots[i-1])/(knots[i]-knots[i-1])
      return (1-t)*samples[i-1]+t*samples[i]
    }
  }
  const pole=spec.kind==='vault'?undefined:apex(path)
  if(spec.kind==='vault'){
    const d=(p:XZ)=>dot(normal,p)-center
    const stations=[0]
    for(let i=1;i<=12;i++){
      const x=arc(i,12).r*span
      stations.push(-x,x)
    }
    const height=(x:number)=>rise*(Math.sqrt(Math.max(0,1-(x*Math.sin(1.29)/span)**2))-Math.cos(1.29))/(1-Math.cos(1.29))
    const knots=stations.filter(x=>Math.abs(x)>=span-eps||path.every(p=>Math.abs(x-d(p))>.016)).sort((a,b)=>a-b)
    strips(path,d,tangent,knots,interpolant(knots,height),true)
  }else if(!pole){
    check(spec.kind!=='spire','凹角把顶峰隔开了，试试拱顶或多峰弧檐。')
    // A single summit cannot see all eaves. Use the lower envelope of
    // finite eave planes and a common curved transfer over its distance.
    // No convex hull bridges a recess. Equal distances on either bank of
    // a ridge produce equal heights, even if only one bank is subdivided.
    const faces=planesFor(path,'hip')
    const ds=faces.flatMap(f=>f.ring.map(p=>evalAt(f.plane,p)))
    const limit=Math.max(...ds),peak=limit*Math.tan(spec.pitch*deg)
    check(limit>.1&&Math.min(...ds)>-1e-6,'凹角密集，请改用拱顶。')
    const arch=spec.kind==='dome'
    const count=arch?12:8
    const profile=(u:number)=>arch?
      (Math.sqrt(Math.max(0,1-((1-u)*Math.sin(1.29))**2))-Math.cos(1.29))/(1-Math.cos(1.29)):
      u**1.72+.075*Math.max(0,1-4*u)**2
    const knots=Array.from({length:count+1},(_,k)=>limit*(arch?1-arc(count-k,count).r:k/count))
      .filter((x,k)=>k===0||k===count||ds.every(y=>Math.abs(x-y)>.025))
    const height=interpolant(knots,x=>peak*profile(x/limit))
    for(const f of faces)strips(f.ring,p=>evalAt(f.plane,p),left(f.plane.n),knots,height,false)
    for(const [i,p] of path.entries())rim.push([at(p,height(0)),at(next(path,i),height(0))])
  }else{
    const center=pole,sweep=spec.kind==='swept'
    const count=spec.kind==='spire'?1:sweep?7:Math.min(12,Math.max(6,Math.floor(690/path.length)))
    const lift=path.map((a,i)=>{
      const u=unit(path.at(i-1)!,a),v=unit(a,next(path,i))
      return Math.max(0,cross(u,v))**2*Math.min(rise*.22,1.15)
    })
    for(const [i,a] of path.entries()){
      const b=next(path,i)
      const div=sweep?Math.min(Math.max(1,Math.floor(42/path.length)),Math.max(1,Math.floor(dist(a,b)/.75))):1
      const sample=(j:number,k:number)=>{
        const t=j/div,p=mid(a,b,t)
        if(sweep){
          const r=k/count,corner=lift[i]*(1-t)**3+next(lift,i)*t**3
          return at(mid(center,p,r),rise*(1-r)**1.72+corner*r**4)
        }
        const {r,y}=arc(k,count)
        return at(mid(center,p,r),rise*y)
      }
      for(let j=0;j<div;j++){
        rim.push([sample(j,count),sample(j+1,count)])
        for(let k=1;k<=count;k++){
          const v0=sample(j,k-1),v1=sample(j,k),v2=sample(j+1,k),v3=sample(j+1,k-1)
          if(k===1)panel(v0,v1,v2)
          else if(sweep){panel(v0,v1,v2);panel(v0,v2,v3)}
          else panel(v0,v1,v2,v3)
        }
      }
    }
  }
  const area=panels.reduce((s,f)=>s+polygonArea(f.ring),0)
  check(Math.abs(area-polygonArea(path))<1e-5,'曲面没有完整覆盖屋檐，请调整轮廓。')
  return {panels,edges,rim,multi:spec.kind!=='vault'&&!pole}
}

// Intersect every wall with the surface creases. Retain all crossings, so
// gable infill also works on oblique end walls and re-entrant court edges.
function wallSection(a:XZ,b:XZ,mesh:ReturnType<typeof surfaces>){
  const axis=sub(b,a)
  const sample=(p:XZ)=>{
    const f=mesh.panels.find(f=>inside(p,f.ring)||edgeDistance(p,f.ring)<1e-6)
    check(f,'墙面越出了屋檐，请缩小出檐。')
    return f.h(p)
  }
  const hits=[{t:0,h:sample(a)},{t:1,h:sample(b)}]
  for(const [c,d] of mesh.edges){
    const edge=sub(d.p,c.p),den=cross(axis,edge)
    if(Math.abs(den)<1e-10)continue
    const u=sub(c.p,a),t=cross(u,edge)/den,s=cross(u,axis)/den
    if(t>eps&&t<1-eps&&s>=-eps&&s<=1+eps)hits.push({t,h:c.h+s*(d.h-c.h)})
  }
  return hits.sort((a,b)=>a.t-b.t).filter((v,i,a)=>!i||v.t-a[i-1].t>eps)
}

export function makeCurve(r:Recipe,spec:CurveRoof,extent:number):Node[]{
  const s=r.sketch,p=r.parameters
  check(s.closed&&(p.kind==='wall'||p.kind==='solid'),'请先围成一圈墙。')
  check(spec.pitch>=8&&spec.pitch<=45&&spec.eave>=0&&spec.eave<=1.2,'请检查坡度和出檐。')
  const lip=p.kind==='wall'?p.thickness/2:0
  const perimeter=spans(r,lip||.001),cw=signed(s.points)<0
  function offset(d:number){
    const path=perimeter.map(e=>strip(e,0,e.length,d)[cw?3:0])
    check(path.every((pt,i)=>dot(sub(next(path,i),pt),perimeter[i].axis)>.01),'凹角放不下屋檐，请缩短出檐。')
    if(cw)path.reverse()
    patternStations(path,true,3,'inward')
    return path
  }
  const wall=offset(lip),ring=offset(lip+spec.eave)
  check(ring.length<=96,'请把曲面外轮廓简化到 96 条边以内。')
  check(ring.every(pt=>place(s,pt).every(q=>Math.abs(q)<extent/2-.1)),'屋檐超出场地，请缩短出檐。')
  const mesh=surfaces(ring,spec)
  const cap=p.roof?Math.min(.18,p.thickness*.55)*(p.kind==='wall'?1.55:1):0
  const y=s.origin[1]+p.lift+p.height*p.levels+cap,base=y+.26,skin=.095
  const nodes:Node[]=[]
  function piece(token:string,name:string,pos:XZ,low:number,yaw:number,roll:number,
                 w:number,d:number,h:number,surface:Surface,poly?:XZ[]){
    check(nodes.length<1600,'曲面分片过多，请简化轮廓。')
    if(poly)check(polygonArea(poly)>=.000101,'屋面有细碎的窄角，请调整出檐或改用另一种顶。')
    nodes.push(nodeSchema.parse({id:r.id+'_roof_'+token,name,note:'sketch-roof@1/'+(token==='base'?JSON.stringify(spec):r.id),snap:'absolute',
      position:v3(place(s,pos),low).map(round),rotation:[0,round(yaw+s.yaw),round(roll)],
      body:{kind:'shape',shape:poly?'extrusion':'box',width:round(Math.max(.005,w)),
        depth:round(Math.max(.005,d)),height:round(h),surface,...(poly?{area:poly.map(q=>q.map(round))}:{})}}))
  }
  const box=bounds(wall)
  piece('base','顶板',box.center,y-.012,0,0,box.width,box.depth,.155,'wood',wall.map(q=>sub(q,box.center)))
  for(const [i,f] of mesh.panels.entries()){
    // A rolled SDK prism has its origin at the bottom. Move the bottom
    // uphill by the horizontal component of the thickness to keep top
    // vertices coincident after transformation, including at the apex.
    const grade=Math.hypot(...f.slope),angle=Math.atan(grade)
    const n:XZ=grade<1e-10?[1,0]:[f.slope[0]/grade,f.slope[1]/grade]
    const yaw=-Math.atan2(n[1],n[0])/deg,cos=Math.cos(angle)
    const xy=f.ring.map(q=>rotate(q,-yaw)),b=bounds(xy),c=rotate(b.center,yaw)
    const poly=xy.map(([u,v]):XZ=>[(u-b.center[0])/cos,v-b.center[1]])
    piece('face'+spec.kind+i,mesh.multi?(spec.kind==='dome'?'连拱穹面':'多峰弧檐'):'曲面顶板',add(c,n,skin*Math.sin(angle)),base+f.h(c)-skin*cos,yaw,angle/deg,
      b.width/cos,b.depth,skin,spec.surface,poly)
  }
  for(const [i,a] of wall.entries()){
    const b=next(wall,i),len=dist(a,b),tangent=unit(a,b),inward=left(tangent)
    const points=wallSection(a,b,mesh)
    const top=points.map(({t,h}):XZ=>[h+.09,(t-.5)*len])
    const poly:XZ[]=[[0,-len/2],...top,[0,len/2]]
    piece('end'+i,'曲面山墙',add(mid(a,b),inward,-.001),y+.13,Math.atan2(tangent[0],tangent[1])/deg,90,
      Math.max(...top.map(q=>q[0])),len,.075,'plaster',poly)
  }
  for(const [i,[a,b]] of mesh.rim.entries()){
    const len=dist(a.p,b.p)
    if(len<.002)continue
    const h=.155,angle=Math.atan2(b.h-a.h,len),u=unit(a.p,b.p)
    const center=add(mid(a.p,b.p),u,h*Math.sin(angle)/2)
    piece('lip'+i,'曲面包边',center,base+(a.h+b.h-h*Math.cos(angle))/2-.055,
      -Math.atan2(u[1],u[0])/deg,angle/deg,Math.hypot(len,b.h-a.h)+.008,.092,h,'metal')
  }
  return nodes
}
