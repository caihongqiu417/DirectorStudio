import {add,check,place,type Recipe} from '../../sdk/assembly-query.js'
import {bounds,deg,dist,edgeDistance,horizontal,mid,nodeSchema,patternStations,polygonArea,rect,rotate,v3,
  type Node,type XZ} from '../../sdk/index.js'
import {cross,dissolve,signed,sub} from './pitches.js'
import {makeCourt} from './court.js'
import {makeBasicRoof,type BasicRoof} from './roof.js'

/** 外墙皮的局部 XZ，增高从直接承载层的顶板标高起算，单位米。 */
export type Mass={points:XZ[],height:number,kind:BasicRoof['kind']}
type Settings=Omit<BasicRoof,'kind'>&{kind:string}
type Layer=Mass&{id:number,area:number,parts:XZ[][],children:Layer[],eave:number}
const eps=1e-8
const side=(a:XZ,b:XZ,q:XZ)=>cross(sub(b,a),sub(q,a))
const next=(p:XZ[],i:number)=>p[(i+1)%p.length]
const round=(n:number)=>+n.toFixed(8)
function clean(p:XZ[]){
  const q=p.slice()
  for(let i=q.length-1;i>=0&&q.length>=3;i--)
    if(edgeDistance(q[i],[q.at(i-1)!,next(q,i)])<eps)q.splice(i,1)
  return q.length<3||polygonArea(q)<1e-10?[]:q
}
// Keep convex panels intact. Concave panels are partitioned before subtraction,
// so one cut can produce several non-touching pieces or a hole.
function partition(ring:XZ[]):XZ[][]{
  const p=clean(ring)
  check(p.length,'上层的轮廓太窄，请拉开两边。')
  if(signed(p)<0)p.reverse()
  const parts:XZ[][]=[]
  while(p.some((b,i)=>side(p.at(i-1)!,b,next(p,i))< -eps)){
    const i=p.findIndex((b,i)=>{
      const a=p.at(i-1)!,c=next(p,i)
      return side(a,b,c)>eps&&!p.some(v=>v!==a&&v!==b&&v!==c&&
        side(a,b,v)>=-eps&&side(b,c,v)>=-eps&&side(c,a,v)>=-eps)
    })
    check(i>=0,'加层轮廓重叠，请移开转角。')
    parts.push([p.at(i-1)!,p[i],next(p,i)])
    p.splice(i,1)
  }
  parts.push(p)
  return parts
}

function split(ring:XZ[],a:XZ,b:XZ){
  const inside:XZ[]=[],outside:XZ[]=[]
  const sign=ring.map(q=>side(a,b,q)/dist(a,b))
  for(const [i,p] of ring.entries()){
    const x=sign[i],y=sign[(i+1)%ring.length]
    if(x>=-eps)inside.push(p)
    if(x<=eps)outside.push(p)
    if(x>eps&&y< -eps||x< -eps&&y>eps){
      const m=mid(p,next(ring,i),x/(x-y))
      inside.push(m);outside.push(m)
    }
  }
  return [clean(inside),clean(outside)]
}
// After each clip, only the inside can intersect a subsequent half-plane.
// All outside fragments are disjoint and can be emitted directly.
function difference(subject:XZ[],cut:XZ[]){
  let overlap=subject
  const rest:XZ[][]=[]
  for(const [i,a] of cut.entries()){
    const [keep,outer]=split(overlap,a,next(cut,i))
    if(!keep.length)return {overlap:[],rest:[subject]}
    if(outer.length)rest.push(outer)
    overlap=keep
  }
  return {overlap,rest}
}
function common(a:Pick<Layer,'parts'>,b:Pick<Layer,'parts'>){
  let sum=0
  for(const p of a.parts)for(const q of b.parts)sum+=polygonArea(difference(p,q).overlap)
  return sum
}
const clearance=(a:XZ[],b:XZ[])=>Math.min(...a.map(p=>edgeDistance(p,b)),...b.map(p=>edgeDistance(p,a)))

function stack(r:Recipe,input:Settings,masses:Mass[]){
  check(input.kind==='flat'||input.kind==='hip'||input.kind==='gable','加层前请把底层设成多坡顶、双坡顶或平顶。')
  const levels=[{points:r.sketch.points,kind:input.kind,height:0},...masses]
  const sorted:Layer[]=levels.map(({points,kind,height},id)=>{
    if(id){
      check(points.length>=3&&points.length<=96&&polygonArea(points)>.1,'上层需要 3 到 96 个转角，面积大于 0.1 平方米。')
      patternStations(points,true,3,'inward')
      check(height>=.6&&height<=40,'每次增高 0.6 到 40 米。')
    }
    check(kind==='flat'||kind==='hip'||kind==='gable','请选择上层屋顶。')
    return {id,kind,height,points,parts:partition(points),area:polygonArea(points),children:[],eave:input.eave}
  })
  // Rebuild the containment tree by area. Input order only determines IDs.
  const root=sorted[0]
  sorted.sort((a,b)=>b.area-a.area)
  check(root===sorted[0],'请把上层画在底层外墙内。')
  for(let i=1;i<sorted.length;i++){
    const child=sorted[i]
    let parent:Layer|undefined
    for(const larger of sorted.slice(0,i)){
      const overlap=common(larger,child)
      if(overlap<1e-7)continue
      check(child.area-overlap<1e-6,larger.id?'两块上层局部重叠，请分开、共边或完整套在里面。':'请把上层画在底层外墙内。')
      check(larger.area-child.area>1e-5,'两层完全重合，请调整已有层高度。')
      parent=larger
    }
    check(parent,'请把上层画在底层外墙内。')
    // At a party wall the two eaves stop flush. Independent roof heights
    // remain unchanged. Mitres can reach twice the perpendicular overhang.
    for(const sibling of parent.children){
      const gap=clearance(child.points,sibling.points)
      const reach=Math.max(0,(gap-.16)/4)
      sibling.eave=Math.min(sibling.eave,reach)
      child.eave=Math.min(child.eave,reach)
    }
    parent.children.push(child)
  }
  return root
}

type Cut={panels:Node[],removed:number}
// A grazing cut may split off a sliver solely because we decomposed the
// input. Rejoin across a shared segment on this plane, never across a hole.
function coalesce(parts:XZ[][],threshold:number){
  const plane={n:[0,0] as XZ,b:0}
  for(let i=parts.length-1;i>=0;i--){
    const a=parts[i]
    if(polygonArea(a)>=threshold)continue
    for(const [j,b] of parts.entries()){
      if(i===j||!a.some(v=>edgeDistance(v,b)<eps*3))continue
      const joined=dissolve([{ring:a,plane},{ring:b,plane}])
      if(joined.length!==1)continue
      const points=joined[0].ring
      if(points.some((p,k)=>points.slice(k+1).some(q=>dist(p,q)<eps)))continue
      if(Math.abs(polygonArea(points)-polygonArea(a)-polygonArea(b))>1e-8)continue
      parts[j]=points
      parts.splice(i,1)
      break
    }
  }
}
/** Project the top of a rolled SDK prism, crop in sketch space and invert
 * that same affine map. The slope, original ridge height and thickness stay
 * fixed even when the remaining pieces no longer share a centre. */
function crop(n:Node,r:Recipe,children:Layer[],plate:number,face:boolean):Cut{
  const b=n.body
  if(!children.length||b.kind!=='shape')return {panels:[n],removed:0}
  const roll=n.rotation[2]*deg,sin=Math.sin(roll),cos=Math.cos(roll)
  const yaw=n.rotation[1]-r.sketch.yaw
  const origin=rotate(sub(horizontal(n.position),horizontal(r.sketch.origin)),-r.sketch.yaw)
  const center=add(origin,rotate([-b.height*sin,0],yaw))
  const outline=(b.area??rect([0,0],b.width,b.depth)).map(([x,z])=>add(center,rotate([x*cos,z],yaw)))
  const local=(q:XZ):XZ=>{const [u,v]=rotate(sub(q,center),-yaw);return [u/cos,v]}
  const area=polygonArea(outline)
  let parts=partition(outline),removed=0
  for(const child of children){
    for(const cutter of child.parts){
      parts=parts.flatMap(p=>{
        const {overlap,rest}=difference(p,cutter)
        if(!overlap.length)return rest
        if(face){
          const edge=overlap.filter(q=>edgeDistance(q,child.points)<1e-6)
          const peak=Math.max(...edge.map(q=>n.position[1]+local(q)[0]*sin+b.height*cos))
          const rise=peak-plate+.16
          check(rise<child.height,'第 '+child.id+' 块上层会被下方屋脊挡住。请增高到 '+(Math.ceil(rise*10+.01)/10)+' 米以上，或减小下方坡度。')
        }
        removed+=polygonArea(overlap)
        return rest
      })
      check(parts.length<2500,'分割出的屋面太多，请减少转折。')
    }
  }
  if(removed<1e-8)return {panels:[n],removed:0}
  check(Math.abs(area-removed-parts.reduce((s,p)=>s+polygonArea(p),0))<1e-5,'屋面交接不完整，请调整上层轮廓。')
  const panels:Node[]=[]
  coalesce(parts,.000101*cos)
  for(const p of parts){
    const ring=p.map(local),box=bounds(ring),[x,z]=box.center
    const c=add(horizontal(n.position),rotate([x*cos,z],n.rotation[1]))
    // An isolated triangle at a ridge may be only millimetres across.
    // Keep its true area and slope. Use a normalised local X/Z basis so
    // SDK vertices, prism queries and the renderer agree on its world size.
    const area=polygonArea(ring)
    const unit=area>=.000101?1:Math.max(.005,Math.sqrt(area/.001))
    check(area/(unit*unit)>.0001,'转角切出的屋面过小，请稍移上层边线。')
    const vertices=ring.map(q=>sub(q,box.center).map(v=>round(v/unit)))
    panels.push(nodeSchema.parse({...n,id:n.id+'_cut'+panels.length,
      scale:[unit,1,unit],
      position:v3(c,n.position[1]+x*sin).map(round),
      body:{...b,shape:'extrusion',width:round(Math.max(.005,box.width/unit)),
        depth:round(Math.max(.005,box.depth/unit)),area:vertices}}))
  }
  return {panels,removed}
}

export function makeMass(r:Recipe,input:Settings,extent:number,masses:Mass[],holes:XZ[][]=[]):Node[]{
  const root=stack(r,input,masses)
  // The court's floor-to-sky void is independent of tier height. Even a
  // grandchild overhang must not project into an inner opening.
  const court=holes.length?makeCourt(r,input,extent,holes):undefined
  const voids=holes.map(points=>({points,parts:partition(points)}))
  const nodes:Node[]=[],prefix=r.id+'_roof_'
  function guard(layer:Layer){
    for(const hole of voids){
      const gap=clearance(layer.points,hole.points)-r.parameters.thickness/2
      check(gap>.12&&common(layer,hole)<1e-7,'上层碰到了内院，请把轮廓画在院墙外，并留出屋檐的位置。')
      layer.eave=Math.min(layer.eave,(gap-.12)/2)
    }
    layer.children.forEach(guard)
  }
  root.children.forEach(guard)
  function emit(layer:Layer,bottom:number){
    const {id,kind,points,height,children,eave}=layer
    const recipe:Recipe=id?{...r,
      sketch:{...r.sketch,points,keys:points.map((_,i)=>'p'+i)},
      parameters:{...r.parameters,kind:'solid',height,levels:1,lift:bottom-r.sketch.origin[1],roof:false,smooth:0,openings:[]}
    }:r
    const basic=!id&&court?court:makeBasicRoof(recipe,{kind,eave,pitch:input.pitch,surface:input.surface},extent)
    const plate=basic.find(n=>n.id===prefix+'base')!.position[1]+.012
    if(id){
      const box=bounds(points)
      nodes.push(nodeSchema.parse({id:prefix+'tower'+id,name:'上层 '+id,note:'sketch-roof@1/'+r.id,snap:'absolute',
        position:v3(place(r.sketch,box.center),bottom+.13).map(round),rotation:[0,r.sketch.yaw,0],
        body:{kind:'shape',shape:'extrusion',width:box.width,depth:box.depth,height:round(height-.13),
          surface:r.parameters.surface,area:points.map(q=>sub(q,box.center))}}))
    }
    let removed=0
    for(const n of basic){
      const token=n.id.slice(prefix.length)
      if(id){
        n.id+= '_m'+id
        n.note='sketch-roof@1/'+r.id
      }
      const face=token.startsWith('face')
      if(face||token.startsWith('seam')||token.startsWith('ridge')){
        const clipped=crop(n,r,children,plate,face)
        if(face)removed+=clipped.removed
        nodes.push(...clipped.panels)
      }else nodes.push(n)
      check(nodes.length<=2500,'这次加层分件太多，请减少转角或分开搭建。')
    }
    check(Math.abs(removed-children.reduce((v,c)=>v+c.area,0))<.0001,'上层有一部分缺少支撑，请缩小范围。')
    for(const child of children)emit(child,plate)
  }
  emit(root,0)
  return nodes
}
