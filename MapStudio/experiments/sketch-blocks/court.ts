import {ShapeUtils,Vector2} from 'three'
import {add,check,dot,place,spans,type Recipe} from '../../sdk/assembly-query.js'
import {bounds,deg,dist,edgeDistance,horizontal,inside,mid,nodeSchema,patternStations,polygonArea,rotate,v3,
  type XZ,type Node,type Surface} from '../../sdk/index.js'
import {cross,dissolve,evalAt,left,lower,signed,sub,unit,type Face,type Plane} from './pitches.js'
import {curveCourt} from './court-curves.js'
import type {CurveRoof} from './curve.js'

type Input={kind:string,pitch:number,eave:number,surface:'slate'|'terracotta',openCeiling?:boolean}

const opposite=([x,z]:XZ):XZ=>[-x,-z]
const loop=(ring:XZ[],outer:boolean)=>{
  const pts=ring.slice()
  if(pts.length&&dist(pts[0],pts.at(-1)!)<1e-7)pts.pop()
  check(pts.length>=3&&polygonArea(pts)>.1,'请清楚画出围合的院子。')
  patternStations(pts,true,3,'inward')
  return (signed(pts)>0)===outer?pts:pts.reverse()
}
const edges=(ring:XZ[])=>ring.map((a,i)=>{
  const b=ring[(i+1)%ring.length],length=dist(a,b)
  check(length>.03,'院墙转角太近，请稍微拉开。')
  const u=unit(a,b)
  return {a,b,u,n:left(u),length}
})
function offset(ring:XZ[],d:number){
  // All faces have the house on the left, including the courtyard loops.
  const sides=edges(ring)
  const pts=sides.map(({a,n},i)=>{
    const m=sides.at(i-1)!.n,div=1+dot(m,n)
    check(div>.085,'院墙转角太尖，请稍微展开。')
    return add(a,add(n,m),-d/div)
  })
  check(sides.every(({u},i)=>dot(u,sub(pts[(i+1)%pts.length],pts[i]))>.025),
    '院墙拐角放不下屋檐，请减小出檐或拉开拐角。')
  patternStations(pts,true,3,'inward')
  return pts
}
function separate(a:XZ[],b:XZ[],space:number){
  const crosses=(p:XZ,q:XZ,c:XZ,d:XZ)=>cross(sub(q,p),sub(c,p))*cross(sub(q,p),sub(d,p))<0
  const other=edges(b)
  return a.every(p=>edgeDistance(p,b)>space)&&b.every(p=>edgeDistance(p,a)>space)&&
    edges(a).every(({a:p,b:q})=>other.every(({a:c,b:d})=>!(crosses(p,q,c,d)&&crosses(c,d,p,q))))
}
const net=(rings:XZ[][])=>rings.reduce((area,r)=>area+signed(r),0)
function triangulate(rings:XZ[][]){
  const pts=rings.flat(),vectors=rings.map(r=>r.map(([x,z])=>new Vector2(x,z)))
  const triangles=ShapeUtils.triangulateShape(vectors[0],vectors.slice(1)).map(ids=>{
    const ps=ids.map(i=>pts[i])
    return signed(ps)>0?ps:ps.reverse()
  }).filter(t=>polygonArea(t)>1e-9)
  check(triangles.length&&Math.abs(net(triangles)-net(rings))<.00001,'内院边界相交，请移开重叠部分。')
  return triangles
}

function divide(rings:XZ[][],kind:string){
  const outer=edges(rings[0]),groups:Plane[][]=[]
  const at=(n:XZ,p:XZ):Plane=>({n,b:-dot(n,p)})
  if(kind==='gable'){
    const {n}=outer.reduce((a,b)=>a.length>=b.length?a:b),q=rings[0].map(p=>dot(n,p))
    groups.push([{n,b:-Math.min(...q)}],[{n:opposite(n),b:Math.max(...q)}])
  }else if(kind==='hip'){
    for(const ring of rings){
      const sides=edges(ring)
      for(const [i,{a,b,u,n}] of sides.entries()){
        const prev=sides.at(i-1)!,next=sides[(i+1)%sides.length]
        groups.push([at(n,a),at(opposite(n),a),
          at(cross(prev.u,u)<-1e-6?prev.n:opposite(u),a),
          at(cross(u,next.u)<-1e-6?next.n:u,b)])
      }
    }
  }
  let cells:Face[]=triangulate(rings).map(ring=>({ring,plane:{n:[0,0],b:groups.length?1e6:0}}))
  for(const group of groups)cells=lower(cells,group)
  cells=cells.filter(c=>polygonArea(c.ring)>1e-9)
  // Never fill a hole by dissolving coplanar cells into a single polygon.
  // A continuous plane can encircle a whole court, especially on a gable.
  if(groups.length){
    const merged=dissolve(cells)
    if(merged.every(f=>signed(f.ring)>0)&&Math.abs(net(merged.map(f=>f.ring))-net(rings))<1e-5)
      cells=merged
  }
  check(Math.abs(net(cells.map(f=>f.ring))-net(rings))<1e-5,'屋面没有盖严，请拉开院角。')
  const height=(pt:XZ)=>groups.length?Math.min(...groups.map(g=>Math.max(...g.map(p=>evalAt(p,pt))))):0
  return {cells,height}
}

/** The lintel is also the exact door reference. Re-read it after moving,
 * saving or reopening instead of guessing the entrance from a bounding box. */
export function courtDoors(nodes:readonly Node[],id:string){
  const floor=nodes.find(n=>n.id.startsWith(id+'_roof_courtwall')&&!n.id.includes('wallframe'))?.position[1]??0
  return nodes.flatMap(n=>{
    if(!n.id.startsWith(id+'_roof_courtlintel')||n.body.kind!=='shape')return []
    return [{point:horizontal(n.position),normal:rotate([0,1],n.rotation[1]),width:n.body.width,
      height:n.position[1]-floor,
      run:n.body.depth/2+.5}]
  })
}

export function makeCourt(r:Recipe,input:Input,extent:number,holes:XZ[][]):Node[]{
  const {sketch:s,parameters:p}=r
  check(s.closed&&p.kind==='wall','请先选中一圈围好的墙。')
  const curved=['dome','vault','spire','swept'].includes(input.kind)
  check(curved||['hip','gable','flat'].includes(input.kind),'请选择屋顶形状。')
  check(!input.openCeiling||p.levels===1,'多层建筑需要楼板，请保留吊顶。')
  check(holes.length,'请在外墙内画出院子。')
  const half=p.thickness/2,floor=s.origin[1]+p.lift
  const top=floor+p.height*p.levels+(p.roof?Math.min(.18,p.thickness*.55)*1.55:0)
  const doorHeight=Math.min(2.3,p.height-.12)
  check(doorHeight>1.78,'请提高墙体，让内院门能走通。')
  const outer=spans(r,half)
  const loops=[loop(outer.map(e=>e.a),true),...holes.map(h=>loop(h,false))]
  check(loops.flat().length<=96,'外墙和院墙合计最多 96 条直边，请简化转折。')
  for(let i=1;i<loops.length;i++){
    const h=loops[i]
    check(inside(h[0],loops[0])&&separate(loops[0],h,p.thickness+.65),
      '请把内院画在外墙里，墙面之间留出至少 65 厘米。')
    for(let j=1;j<i;j++)check(!inside(h[0],loops[j])&&!inside(loops[j][0],h)&&separate(loops[j],h,p.thickness+.65),
      '请把院子分开，墙面之间留出至少 65 厘米。')
  }
  const walls=loops.map(ring=>offset(ring,half))
  const eaves=loops.map(ring=>offset(ring,half+input.eave))
  check(eaves.flat().every(q=>place(s,q).every(x=>Math.abs(x)<extent/2-.1)),'屋檐越过场地，请向内移动。')
  for(let i=1;i<eaves.length;i++)
    check(polygonArea(eaves[i])>.15&&eaves[i].every(q=>inside(q,loops[i])),
      '出檐挡住了院子，请缩短出檐或扩大院子。')
  const shell=curved?curveCourt(eaves,input as CurveRoof):undefined
  const {cells,height}=shell??divide(eaves,input.kind)
  const slope=curved?1:input.kind==='flat'?0:Math.tan(input.pitch*deg)
  const base=top+(curved?.26:.27)
  const y=(q:XZ)=>base+slope*height(q)
  const nodes:Node[]=[]
  const round=(v:number)=>Number(v.toFixed(8))+0
  function piece(token:string,name:string,position:XZ,low:number,yaw:number,roll:number,
    width:number,depth:number,h:number,surface:Surface,area?:XZ[]){
    check(nodes.length<2500,'屋面分件太多，请减少转折。')
    // A cut grazing a panel corner may leave an isolated millimetre-scale
    // triangle. Keep its real footprint via the SDK's local basis scale.
    const size=area?polygonArea(area):1
    const scale=size<.000101?Math.max(.005,Math.sqrt(size/.001)):1
    check(size/(scale*scale)>.0001,'屋面有过小的碎片，请调整出檐或移动院角。')
    nodes.push(nodeSchema.parse({id:r.id+'_roof_'+token,name,snap:'absolute',
      scale:[scale,1,scale],
      position:v3(place(s,position),low).map(round),rotation:[0,round(yaw+s.yaw),round(roll)],
      body:{kind:'shape',shape:area?'extrusion':'box',width:round(Math.max(width/scale,.005)),
        depth:round(Math.max(depth/scale,.005)),height:round(h),surface,
        ...(area?{area:area.map(q=>q.map(v=>round(v/scale)))}:{})}}))
  }
  function slab(token:string,name:string,pts:XZ[],bottom:number,h:number,surface:Surface){
    const {center,width,depth}=bounds(pts)
    piece(token,name,center,bottom,0,0,width,depth,h,surface,pts.map(v=>sub(v,center)))
  }
  function beam(token:string,name:string,a:XZ,b:XZ,h1:number,h2:number,w:number,h:number,surface:Surface){
    if(dist(a,b)<.015)return
    const [x,z]=sub(b,a),yaw=-Math.atan2(z,x)/deg,angle=Math.atan2(h2-h1,dist(a,b))
    piece(token,name,add(mid(a,b),unit(a,b),h*Math.sin(angle)/2),(h1+h2-h*Math.cos(angle))/2,
      yaw,angle/deg,Math.hypot(h1-h2,dist(a,b)),w,h,surface)
  }
  const entries=p.openings.flatMap(o=>outer.filter(e=>e.edge===o.edge&&e.from<=o.t&&e.to>=o.t)
    .map(e=>mid(e.a,e.b,(o.t-e.from)/(e.to-e.from))))
  // The inner façade uses mitered strips. Leave a continuous, unobstructed
  // passage on the side facing the nearest exterior entrance when possible.
  for(let k=1;k<loops.length;k++){
    const ring=loops[k],sides=edges(ring),back=offset(ring,-half),front=walls[k]
    const choices=sides.flatMap(({a,b,u,n,length},i)=>{
      const j=(i+1)%ring.length
      const start=Math.max(0,dot(u,sub(front[i],a)),dot(u,sub(back[i],a)))+.12
      const end=length+Math.min(0,dot(u,sub(front[j],b)),dot(u,sub(back[j],b)))-.12
      const width=Math.min(1.6,end-start)
      if(width<.76)return []
      const center=add(a,u,(start+end)/2)
      for(const direction of [-1,1]){
        const q=add(center,n,direction*(half+.5))
        if(inside(q,ring)!==(direction<0)||loops.some(r=>edgeDistance(q,r)<half+.3))return []
      }
      const cost=entries.length?Math.min(...entries.map(q=>dist(q,center)+Math.max(0,-dot(n,sub(q,center))))):0
      return [{i,width,center,score:cost-width-length*.02}]
    }).sort((a,b)=>a.score-b.score)
    check(choices.length,'请拉长一段院墙，给内院门留出通行空间。')
    const door=choices[0]
    for(const [i,{u,n}] of sides.entries()){
      const j=(i+1)%ring.length,id=k+'_'+i
      const wall=(suffix:string,pts:XZ[])=>slab('courtwall'+id+suffix,'院墙',pts,floor,top-floor,p.surface)
      if(i!==door.i){wall('',[front[i],front[j],back[j],back[i]]);continue}
      const a=add(door.center,u,-door.width/2),b=add(door.center,u,door.width/2)
      wall('a',[front[i],add(a,n,-half),add(a,n,half),back[i]])
      wall('b',[add(b,n,-half),front[j],back[j],add(b,n,half)])
      const yaw=-Math.atan2(u[1],u[0])/deg
      piece('courtlintel'+k,'内院门楣',door.center,floor+doorHeight,yaw,0,
        door.width,p.thickness,top-floor-doorHeight,p.trim)
      // Project the frame beyond both wall faces. The inside edges stay
      // flush with the cut, preserving the authored clear width and height.
      for(const face of [-1,1]){
        const key=k+'_'+face
        for(const side of [-1,1]){
          const center=add(door.center,u,side*(door.width/2+.047))
          piece('courtwallframepost'+key+'_'+side,'院门立柱',add(center,n,face*(half+.02)),floor+.15,yaw,0,
            .094,.04,doorHeight-.15,p.trim)
          piece('courtwallframefoot'+key+'_'+side,'门柱脚',add(add(center,u,side*.007),n,face*(half+.026)),floor,yaw,0,
            .108,.052,.15,'metal')
        }
        piece('courtwallframehead'+key,'院门横梁',add(door.center,n,face*(half+.028)),floor+doorHeight,yaw,0,
          door.width+.23,.056,.112,p.trim)
      }
    }
  }
  if(input.openCeiling){
    // A beam closes only the wall width. No hidden full-area collision
    // proxy remains between an indoor camera and the roof's underside.
    let index=0
    for(const [k,front] of walls.entries()){
      const rear=offset(loops[k],-half)
      for(const [i,a] of front.entries()){
        const j=(i+1)%front.length
        slab(index?'plate'+index:'base','墙顶环梁',[a,front[j],rear[j],rear[i]],top-.012,.155,'wood')
        index++
      }
    }
  }else triangulate(walls).forEach((pts,i)=>slab(i?'plate'+i:'base','顶板',pts,top-.012,.155,'wood'))
  const ridges=new Set<string>(),key=(p:XZ)=>p.map(x=>x.toFixed(5)).join('/')
  for(const [i,{plane,ring:pts}] of cells.entries()){
    // Tilt a real slab about its local Z axis. Its upper face projects
    // exactly to the footprint, so the inner opening stays visible.
    const grade=Math.hypot(...plane.n)
    const n:XZ=grade>1e-10?[plane.n[0]/grade,plane.n[1]/grade]:[1,0]
    const yaw=-Math.atan2(n[1],n[0])/deg,angle=Math.atan(slope*grade)
    const cos=Math.cos(angle),sin=Math.sin(angle),skin=curved?.095:.085
    const local=pts.map(v=>rotate(v,-yaw)),{center,width,depth}=bounds(local)
    const c=rotate(center,yaw)
    const outline=local.map(([x,z]):XZ=>[(x-center[0])/cos,z-center[1]])
    const peak=shell?.peakIds.get(i)
    const token=curved?'face'+input.kind+(peak===undefined?i:'_peak'+peak):'face'+i
    piece(token,curved?'曲面屋板':'屋面',add(c,n,skin*sin),base+slope*evalAt(plane,c)-skin*cos,yaw,angle/deg,
      width/cos,depth,skin,input.surface,outline)
    if(!slope||curved)continue
    for(let j=0;j<pts.length;j++){
      const a=pts[j],b=pts[(j+1)%pts.length],m=mid(a,b)
      if(dist(a,b)<.015||eaves.some(r=>edgeDistance(m,r)<1e-5))continue
      const id=[key(a),key(b)].sort().join(':')
      if(ridges.has(id))continue
      ridges.add(id)
      // Skip triangulation diagonals when a plane encloses a whole court.
      const side=left(unit(a,b)),step=Math.min(.001,dist(a,b)*.01)
      const rise=height(add(m,side,step))+height(add(m,side,-step))-2*height(m)
      if(Math.abs(rise)<1e-7)continue
      beam('ridge'+i+'_'+j,rise>0?'天沟':'屋脊',a,b,y(a)+.012,y(b)+.012,
        rise>0?.075:.145,rise>0?.05:.105,'metal')
    }
    const count=Math.min(48,Math.ceil(depth/.73))
    for(let lane=1;lane<count;lane++){
      const z=center[1]-depth/2+depth*lane/count,xs:number[]=[]
      local.forEach(([x1,z1],j)=>{
        const [x2,z2]=local[(j+1)%local.length]
        if((z1>z)!==(z2>z))xs.push(x1+(x2-x1)*(z-z1)/(z2-z1))
      })
      xs.sort((a,b)=>a-b)
      for(let j=0;j+1<xs.length;j+=2){
        if(xs[j+1]-xs[j]<.34)continue
        const a=rotate([xs[j]+.06,z],yaw),b=rotate([xs[j+1]-.06,z],yaw)
        beam('seam'+i+'_'+lane+'_'+j,'屋面压条',a,b,y(a)+.01,y(b)+.01,.032,.038,input.surface)
      }
    }
  }
  function segments(a:XZ,b:XZ,emit:(p:XZ,q:XZ,j:number)=>void){
    const d=sub(b,a),ts=[0,1]
    if(slope)for(const {ring} of cells)for(let i=0;i<ring.length;i++){
      const l=ring[i],r=ring[(i+1)%ring.length],v=sub(r,l),det=cross(d,v)
      if(Math.abs(det)<1e-8)continue
      const t=cross(sub(l,a),v)/det,u=cross(sub(l,a),d)/det
      if(t>0&&t<1&&u>=-1e-6&&u<=1+1e-6)ts.push(t)
    }
    const len=dist(a,b)
    let last=0,j=0
    for(const t of ts.sort((x,y)=>x-y)){
      if((t-last)*len<.005||(t<1&&(1-t)*len<.005))continue
      emit(mid(a,b,last),mid(a,b,t),j++)
      last=t
    }
  }
  for(let k=0;k<loops.length;k++){
    for(const [i,{a,b}] of edges(eaves[k]).entries())segments(a,b,(l,q,j)=>{
      const id=k+'_'+i+'_'+j,h1=y(l),h2=y(q)
      beam('lip'+id,'檐口',l,q,h1-.055,h2-.055,.085,.155,'wood')
      beam('drip'+id,'封檐',l,q,h1+.008,h2+.008,.12,.052,'metal')
      if(!slope)beam('rim'+id,'女儿墙',l,q,h1+.16,h2+.16,.16,.32,'plaster')
    })
    for(const [i,{a,b,u,n}] of edges(walls[k]).entries()){
      const id=k+'_'+i
      beam('band'+id,'檐梁',a,b,top+.07,top+.07,.085,.148,'wood')
      segments(a,b,(l,q,j)=>{
        const start=top+.112,h1=y(l)-start-.045,h2=y(q)-start-.045,len=dist(l,q)
        piece('end'+id+'_'+j,'山墙',add(mid(l,q),n,-.001),start,Math.atan2(u[0],u[1])/deg,90,
          Math.max(h1,h2),len,.10,'plaster',[[0,-len/2],[h1,-len/2],[h2,len/2],[0,len/2]])
      })
    }
  }
  return nodes
}
