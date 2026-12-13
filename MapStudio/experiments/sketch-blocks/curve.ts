import {add,check,dot,place,spans,strip,type Recipe} from '../../sdk/assembly-query.js'
import {bounds,deg,dist,edgeDistance,inside,mid,nodeSchema,patternStations,polygonArea,rotate,v3,
  type Node,type Surface,type XZ} from '../../sdk/index.js'
import {cross,evalAt,left,planesFor,signed,sub,unit} from './pitches.js'

export type CurveRoof={kind:'dome'|'vault'|'swept'|'spire',pitch:number,eave:number,surface:'slate'|'terracotta',openCeiling?:boolean}
export type Station={p:XZ,h:number}
export type Panel={ring:XZ[],slope:XZ,h:(p:XZ)=>number}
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

// A non-star-shaped eave needs several real peaks. Split at visible
// re-entrant corners; prefer cuts which close two notches together and
// avoid thin wedges. No point of the original outline is displaced.
function spireParts(path:XZ[]):XZ[][]{
  const clean=(pts:XZ[])=>{
    const p=pts.filter((v,i)=>dist(v,next(pts,i))>eps)
    for(let j=p.length-1;j>=0&&p.length>3;j--){
      const a=p.at(j-1)!,b=next(p,j)
      const d=sub(p[j],a),axis=unit(a,b)
      if(Math.abs(cross(axis,d))<eps&&dot(axis,d)>=0&&dot(axis,sub(p[j],b))<=0)p.splice(j,1)
    }
    return p
  }
  const turns=(p:XZ[])=>p.map((v,j)=>cross(unit(p.at(j-1)!,v),unit(v,next(p,j))))
  const queue=[clean(path)],result:XZ[][]=[]
  while(queue.length){
    const ring=queue.pop()!,corners=turns(ring)
    const refs=corners.filter(t=>t< -eps).length
    const center=apex(ring)
    if(center&&(!refs||Math.min(...corners)>-.22)){result.push(ring);continue}
    const scale=Math.sqrt(polygonArea(ring))
    let best=-Infinity,split:XZ[][]=[]
    for(const [i,p] of ring.entries()){
      if(corners[i]>=-eps)continue
      const loop=ring.slice(i).concat(ring.slice(0,i))
      const n=loop.length
      const candidate=(q:XZ,j:number)=>{
        const u=sub(q,p),length=dist(p,q)
        if(length<.03||!inside(mid(p,q),loop)||edgeDistance(mid(p,q),loop)<eps)return
        for(let k=1;k<n-1;k++){
          const v=sub(loop[k+1],loop[k]),w=sub(loop[k],p),den=cross(u,v)
          const t=dot(w,u)/(length*length)
          if(t>eps&&t<1-eps&&Math.abs(cross(w,u))<eps*length)return
          if(Math.abs(den)<1e-10)continue
          const m=cross(w,v)/den,f=cross(w,u)/den
          if(m>eps&&m<1-eps&&f>=-eps&&f<=1+eps)return
        }
        const cells=[clean([...loop.slice(0,j+1),q]),clean([p,q,...loop.slice(j+1)])]
        if(cells.some(r=>r.length<3||polygonArea(r)<.002))return
        // A slightly bent straight run should not get an extra tower.
        // This weight only ranks cuts. All measured vertices are retained.
        const rest=cells.reduce((s,r)=>s+turns(r).reduce((a,t)=>a+Math.min(1,Math.max(0,-t/.22)),0),0)
        const widths=cells.map(r=>polygonArea(r)/r.reduce((s,a,i)=>s+dist(a,next(r,i)),0))
        const short=Math.min(...widths)/scale
        const score=(refs-rest)*2+Math.min(.55,short*6)-length/scale
        if(score>best+1e-8){best=score;split=cells}
      }
      for(const v of [loop[1],loop[n-1]]){
        const u=unit(v,p)
        let near=Infinity,index=-1
        for(let j=1;j<n-1;j++){
          const b=sub(loop[j+1],loop[j]),w=sub(loop[j],p),den=cross(u,b)
          if(Math.abs(den)<eps)continue
          const d=cross(w,b)/den,t=cross(w,u)/den
          if(d>eps&&d<near&&t>=-eps&&t<=1+eps){near=d;index=j}
        }
        if(index!==-1){
          const q=add(p,u,near)
          if(dist(q,loop[index])>.03&&dist(q,loop[index+1])>.03)candidate(q,index)
        }
      }
      for(let j=2;j<n-1;j++)if(corners[(i+j)%n]<-eps||!split.length)candidate(loop[j],j)
    }
    if(!split.length&&center){result.push(ring);continue}
    check(split.length&&result.length+queue.length<90,'尖顶间的谷线太窄，请减少凹角或改用拱顶。')
    queue.push(...split)
  }
  return result
}

// Subdivide every shared cut at all incident corners. Both sides use the
// exact same valley points, even at a T junction. Valleys stay below
// both peaks and drain to the original eave.
function makeSpires(path:XZ[],pitch:number,peaks:Station[],panel:(...pts:Station[])=>void){
  const parts=spireParts(path),all=parts.flat()
  const areas=parts.map(polygonArea),maxArea=Math.max(...areas)
  for(const [i,ring] of parts.entries()){
    const c=apex(ring)
    check(c,'尖顶的跨度太小，请拉开转角。')
    const size=axisFor(ring).span,scale=.7+.3*Math.sqrt(areas[i]/maxArea)
    peaks.push(at(c,size*Math.tan(pitch*deg)*1.85*scale))
  }
  const atValley=(p:XZ)=>{
    const d=edgeDistance(p,path)
    if(d<eps)return at(p,0)
    const cap=Math.min(...parts.map((r,i)=>edgeDistance(p,r)<eps?peaks[i].h*.42:Infinity))
    return at(p,Math.min(cap,d*Math.tan(pitch*deg)*.68))
  }
  for(const [i,ring] of parts.entries())for(const [j,a] of ring.entries()){
    const b=next(ring,j),u=unit(a,b),len=dist(a,b)
    const cuts=all.map(p=>({p,d:dot(u,sub(p,a))}))
      .filter(({p,d})=>d>=-eps&&d<=len+eps&&Math.abs(cross(u,sub(p,a)))<eps)
      .sort((l,r)=>l.d-r.d)
    for(let k=1;k<cuts.length;k++){
      const left=cuts[k-1],right=cuts[k]
      if(right.d-left.d<eps)continue
      const p=atValley(left.p),q=atValley(right.p),m=atValley(mid(p.p,q.p))
      if(m.h>eps){panel(peaks[i],p,m);panel(peaks[i],m,q)}
      else panel(peaks[i],p,q)
    }
  }
}

// A truncated ellipse prevents a nearly vertical last panel at the rim.
// The half-span times tan(pitch) specifies the crown above the eave.
function arc(step:number,count:number){
  const a=1.29,t=step*a/count
  return {r:Math.sin(t)/Math.sin(a),y:(Math.cos(t)-Math.cos(a))/(1-Math.cos(a))}
}

/** Local XZ eave, counterclockwise in the X/Z plane. h is the upper
 * skin in metres relative to the eave datum. */
export function curveFaces(path:XZ[],spec:CurveRoof){
  if(signed(path)<0)path=[...path].reverse()
  const peaks:Station[]=[]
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
  }else if(!pole&&spec.kind==='spire'){
    makeSpires(path,spec.pitch,peaks,panel)
    for(const [i,p] of path.entries())rim.push([at(p,0),at(next(path,i),0)])
  }else if(!pole){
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
    if(spec.kind==='spire')peaks.push(at(center,rise))
    const count=spec.kind==='spire'?1:sweep?(spec.openCeiling?Math.min(7,Math.floor(315/path.length)):7):
      Math.min(12,Math.max(6,Math.floor((spec.openCeiling?620:690)/path.length)))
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
  return {panels,edges,rim,peaks,spires:peaks.length,multi:spec.kind!=='vault'&&!pole}
}

// Intersect every wall with the surface creases. Retain all crossings, so
// gable infill also works on oblique end walls and re-entrant court edges.
function wallSection(a:XZ,b:XZ,mesh:ReturnType<typeof curveFaces>){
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

// A summit marker is the ID of one real panel meeting that summit.
export function spireCount(nodes:readonly Node[],id:string){
  return nodes.filter(n=>n.id.startsWith(id+'_roof_facespire_peak')).length
}

export function makeCurve(r:Recipe,spec:CurveRoof,extent:number):Node[]{
  const s=r.sketch,p=r.parameters
  check(s.closed&&(p.kind==='wall'||p.kind==='solid'),'请先围成一圈墙。')
  check(spec.pitch>=8&&spec.pitch<=45&&spec.eave>=0&&spec.eave<=1.2,'请检查坡度和出檐。')
  const open=!!spec.openCeiling
  check(!open||p.kind==='wall'&&p.levels===1&&!p.roof,'挑空需要单层围墙，请先保留楼板。')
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
  const mesh=curveFaces(ring,spec)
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
  if(open){
    for(const [i,e] of perimeter.entries()){
      const q=strip(e,0,e.length,lip),b=bounds(q)
      piece(i?'ring'+i:'base','檐口环梁',b.center,y-.012,0,0,b.width,b.depth,.155,'wood',q.map(x=>sub(x,b.center)))
    }
  }else piece('base','顶板',box.center,y-.012,0,0,box.width,box.depth,.155,'wood',wall.map(q=>sub(q,box.center)))
  const marked=new Set<number>()
  for(const [i,f] of mesh.panels.entries()){
    // A rolled SDK prism has its origin at the bottom. Move the bottom
    // uphill by the horizontal component of the thickness to keep top
    // vertices coincident after transformation, including at the apex.
    const grade=Math.hypot(...f.slope),angle=Math.atan(grade)
    const n:XZ=grade<1e-10?[1,0]:[f.slope[0]/grade,f.slope[1]/grade]
    const yaw=-Math.atan2(n[1],n[0])/deg,cos=Math.cos(angle)
    const xy=f.ring.map(q=>rotate(q,-yaw)),b=bounds(xy),c=rotate(b.center,yaw)
    const poly=xy.map(([u,v]):XZ=>[(u-b.center[0])/cos,v-b.center[1]])
    const k=mesh.peaks.findIndex((v,j)=>!marked.has(j)&&f.ring.some(x=>dist(x,v.p)<eps))
    if(k>=0)marked.add(k)
    const token=k>=0?'facespire_peak'+k:'face'+spec.kind+i
    const label=spec.kind==='spire'?(mesh.multi?'多尖顶':'尖顶'):mesh.multi?(spec.kind==='dome'?'连拱穹面':'多峰弧檐'):'曲面顶板'
    const outer=open?Math.max(.005,skin*cos):skin
    piece(token,label,add(c,n,outer*Math.sin(angle)),base+f.h(c)-outer*cos,yaw,angle/deg,
      b.width/cos,b.depth,outer,spec.surface,poly)
    // Each lower panel is seated by its BOTTOM instead of its top. Both
    // shells share identical plan coordinates at every pitched junction.
    // The wall infill overlaps these shells at their outside intersection.
    if(open)piece('lining'+spec.kind+i,'拱面内衬',c,base+f.h(c)-.15,yaw,angle/deg,
      b.width/cos,b.depth,Math.max(.005,.06*cos),'plaster',poly)
  }
  check(marked.size===mesh.spires,'尖顶和屋面的连接不完整。')
  // Crossing arches and radial ribs follow every real slope break. Clip
  // each span to the wall before giving it a vertical section, including
  // both sides of a recessed facade.
  if(open){
    let ribs=0
    const used=new Set<string>()
    function rib(a:XZ,b:XZ){
      const ab=sub(b,a)
      if(dist(a,b)<.25)return
      const cuts=[0,1]
      for(const [i,p] of wall.entries()){
        const edge=sub(next(wall,i),p),den=cross(ab,edge)
        if(Math.abs(den)<eps)continue
        const t=cross(sub(p,a),edge)/den,u=cross(sub(p,a),ab)/den
        if(t>eps&&t<1-eps&&u>=-eps&&u<=1+eps)cuts.push(t)
      }
      cuts.sort((a,b)=>a-b)
      for(let j=1;j<cuts.length;j++){
        if(!inside(mid(a,b,(cuts[j]+cuts[j-1])/2),wall))continue
        let p=mid(a,b,cuts[j-1]),q=mid(a,b,cuts[j])
        if(dist(p,q)<.34)continue
        const t=unit(p,q)
        if(edgeDistance(p,wall)<eps)p=add(p,t,.072)
        if(edgeDistance(q,wall)<eps)q=add(q,t,-.072)
        const key=[p,q].map(v=>v.map(n=>n.toFixed(5)).join(',')).sort().join('/')
        if(used.has(key))continue
        used.add(key)
        // Use true pitched members. A single vertically extruded side
        // silhouette would require exactly 90 degrees of roll, singular
        // for the SDK's vertical clearance query.
        const stations=wallSection(p,q,mesh)
        for(let k=1;k<stations.length;k++){
          const a=stations[k-1],b=stations[k]
          const span=dist(p,q)*(b.t-a.t),dy=b.h-a.h
          if(span<.002||nodes.length+wall.length+mesh.rim.length>=1599)continue
          const tilt=Math.atan2(dy,span),center=mid(p,q,(a.t+b.t)/2)
          piece('rib'+ribs++,'挑空拱肋',center,base+(a.h+b.h)/2-.268,
            -Math.atan2(t[1],t[0])/deg,tilt/deg,Math.hypot(span,dy)+.006,.086,
            Math.max(.005,.13*Math.cos(tilt)),'wood')
        }
      }
    }
    if(spec.kind==='vault'||(mesh.multi&&spec.kind!=='spire')){
      const {tangent,normal,span,center}=axisFor(ring)
      const xs=ring.map(p=>dot(p,tangent)),lo=Math.min(...xs),hi=Math.max(...xs)
      const bays=Math.min(10,Math.max(2,Math.ceil((hi-lo)/3.8)))
      for(let j=1;j<bays;j++){
        const p=add(add([0,0],tangent,lo+(hi-lo)*j/bays),normal,center)
        rib(add(p,normal,-span-.2),add(p,normal,span+.2))
      }
    }else if(mesh.multi){
      for(const peak of mesh.peaks)for(const f of mesh.panels){
        if(!f.ring.includes(peak.p))continue
        for(const q of f.ring)if(q!==peak.p&&edgeDistance(q,ring)<eps)rib(peak.p,q)
      }
    }else{
      const p=apex(ring)!
      const count=Math.min(10,ring.length)
      for(let j=0;j<count;j++)rib(p,ring[Math.round(j*ring.length/count)])
    }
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
