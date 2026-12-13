import {add,check,dot,place,type Recipe} from '../../sdk/assembly-query.js'
import {bounds,deg,dist,edgeDistance,horizontal,mid,nodeSchema,patternStations,polygonArea,rect,rotate,v3,
  type Node,type XZ} from '../../sdk/index.js'
import {left,signed,sub,unit} from './pitches.js'
import {partition,difference,coalesce} from './mass-clip.js'
import {makeCurve,type CurveRoof} from './curve.js'
import {makeCourt} from './court.js'
import {makeBasicRoof,type BasicRoof} from './roof.js'

/** 外墙皮的局部 XZ，增高从直接承载层的顶板标高起算，单位米。 */
export type Mass={points:XZ[],height:number,kind:BasicRoof['kind']|CurveRoof['kind']}
export type Access={id:number,opening:XZ[],entry?:{edge:number,t:number,width:number}}
type Settings=Omit<BasicRoof,'kind'>&{kind:string}
export type Layer=Mass&{id:number,area:number,parts:XZ[][],children:Layer[],eave:number,parent:number,bottom:number,plate:number}
export const deckThickness=.155,upperWall=.16
const deckRise=deckThickness-.012
const round=(n:number)=>+n.toFixed(8)
const next=(p:XZ[],i:number)=>p[(i+1)%p.length]
function common(a:Pick<Layer,'parts'>,b:Pick<Layer,'parts'>){
  let sum=0
  for(const p of a.parts)for(const q of b.parts)sum+=polygonArea(difference(p,q).overlap)
  return sum
}
const clearance=(a:XZ[],b:XZ[])=>Math.min(...a.map(p=>edgeDistance(p,b)),...b.map(p=>edgeDistance(p,a)))
const closedLoop=(p:XZ[])=>p.length&&dist(p[0],p.at(-1)!)<1e-7?p.slice(0,-1):p

/** Root index 0, otherwise 1 + mass index. Both bottom and plate are the
 * finished floor surface in world Y. All outlines remain in sketch XZ. */
export function stack(r:Recipe,input:Settings,masses:Mass[],holes:XZ[][]=[]):Layer{
  const p=r.parameters
  const cap=p.roof?Math.min(.18,p.thickness*.55)*(p.kind==='wall'?1.55:1):0
  const levels=[{points:r.sketch.points,kind:input.kind,height:p.height*p.levels+cap+deckRise},...masses]
  const sorted:Layer[]=levels.map(({points,kind,height},id)=>{
    if(id){
      check(points.length>=3&&points.length<=96&&polygonArea(points)>.1,'上层需要 3 到 96 个转角，面积大于 0.1 平方米。')
      patternStations(points,true,3,'inward')
      check(height>=.6&&height<=40,'每次增高 0.6 到 40 米。')
    }
    check(kind==='flat'||kind==='hip'||kind==='gable'||kind==='dome'||kind==='vault'||kind==='swept'||kind==='spire','请选择上层屋顶。')
    const bottom=r.sketch.origin[1]+p.lift
    return {id,kind,height,points,parts:partition(points),area:polygonArea(points),children:[],eave:input.eave,
      parent:-1,bottom,plate:round(bottom+height)}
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
    child.parent=parent.id
    child.bottom=parent.plate
    child.plate=round(child.bottom+child.height)
    parent.children.push(child)
  }
  const voids=holes.map(closedLoop).map(points=>({points,parts:partition(points)}))
  for(const layer of sorted.slice(1))for(const hole of voids){
    const gap=clearance(layer.points,hole.points)-p.thickness/2
    check(gap>.12&&common(layer,hole)<1e-7,'上层碰到了内院，请把轮廓画在院墙外，并留出屋檐的位置。')
    layer.eave=Math.min(layer.eave,(gap-.12)/2)
  }
  return root
}
export function massLevels(r:Recipe,input:Settings,masses:Mass[],holes:XZ[][]=[]){
  const levels:Layer[]=[]
  function collect(layer:Layer){levels[layer.id]=layer;layer.children.forEach(collect)}
  collect(stack(r,input,masses,holes))
  return levels
}

type Cut={panels:Node[],removed:number}
type Mask=Pick<Layer,'id'|'parts'|'points'|'height'|'area'>
export class RidgeHeight extends Error{
  constructor(readonly id:number,readonly minimum:number){
    super('第 '+id+' 块上层会被下方屋脊挡住。请增高到 '+minimum+' 米以上，或减小下方坡度。')
  }
}
/** Only an initial sketch with no explicit height can accept this suggestion.
 * Keep the height the player typed or the one in an existing project intact. */
export function fitNewStorey<T>(id:number,initial:number,preview:(height:number)=>T){
  try{return {height:initial,value:preview(initial)}}
  catch(e){
    if(!(e instanceof RidgeHeight)||e.id!==id||e.minimum>40)throw e
    return {height:e.minimum,value:preview(e.minimum)}
  }
}

function shafts(r:Recipe,levels:Layer[],access:Access[]){
  const byId=new Map<number,Access>(),byFloor=new Map<number,Mask[]>()
  if(access.length)check(r.parameters.kind==='wall','楼梯要从可进入的房间起步，请先围墙留门。')
  for(const stop of access){
    const {id}=stop,layer=levels[id]
    check(id>0&&layer&&!byId.has(id),'请检查上层与楼梯的对应关系。')
    check(layer.height-deckThickness>=1.8,'上层太低，请将增高调至 2 米以上。')
    const points=closedLoop(stop.opening)
    check(points.length>=3&&polygonArea(points)>.1,'请留出完整的楼梯口。')
    patternStations(points,true,3,'inward')
    const cut={id,points,parts:partition(points),area:polygonArea(points),height:0}
    check(Math.abs(common(layer,cut)-cut.area)<1e-6&&clearance(layer.points,points)>=upperWall-1e-6,
      '楼梯口压到了上层外墙，请向屋内移。')
    byId.set(id,stop)
    const list=byFloor.get(layer.parent)??[]
    list.push(cut)
    byFloor.set(layer.parent,list)
  }
  for(const {id,entry} of access){
    const parent=levels[id].parent
    check(!parent||byId.has(parent),'请先打通下面一层的楼梯。')
    check(!entry||levels[parent].kind==='flat','上层开门需要平顶露台，请把下方屋面改成平顶。')
  }
  return {byId,byFloor}
}

/** Inset corners meet on a mitre. Keep the authored outside points so
 * the exact cuts in the underlying roof remain flush against each wall. */
function upperRoom(r:Recipe,layer:Layer,access:Access):Node[]{
  const {id,points,bottom,plate}=layer
  const direction=signed(points)>0?1:-1
  const clear=plate-deckThickness-bottom
  const sides=points.map((a,i)=>{
    const b=next(points,i),u=unit(a,b),n=left(u)
    return {a,b,u,n,length:dist(a,b)}
  })
  const inner=sides.map(({a,n},i)=>{
    const prev=sides.at(i-1)!.n,d=1+dot(n,prev)
    check(d>.1,'上层有过尖的墙角，请展开转折。')
    return add(a,add(n,prev),direction*upperWall/d)
  })
  patternStations(inner,true,3,'inward')
  check(Math.abs(common(layer,{parts:partition(inner)})-polygonArea(inner))<1e-6,
    '内墙挤到外面了，请拉大上层的间距。')
  const out:Node[]=[],prefix=r.id+'_roof_upper'
  const entry=access.entry
  if(entry)check(sides[entry.edge]&&entry.width>.58&&entry.t>0&&entry.t<1,'请在上层墙面上留出足够宽的门。')
  for(const [i,{a,b,u,n,length}] of sides.entries()){
    const ia=inner[i],ib=next(inner,i),token=id+'_'+i
    check(length>.015&&dot(u,sub(ib,ia))>.015,'上层内墙没有空间，请拉开墙角。')
    const wall=(suffix:string,path:XZ[])=>{
      const box=bounds(path)
      out.push(nodeSchema.parse({id:prefix+'wall'+token+suffix,name:'上层墙 '+id,note:'sketch-roof@1/'+r.id,
        snap:'absolute',position:v3(place(r.sketch,box.center),bottom).map(round),rotation:[0,r.sketch.yaw,0],
        body:{kind:'shape',shape:'extrusion',width:box.width,depth:box.depth,height:round(clear),
          surface:r.parameters.surface,area:path.map(q=>sub(q,box.center))}}))
    }
    if(!entry||entry.edge!==i){wall('',[a,b,ib,ia]);continue}
    const center=mid(a,b,entry.t),l=add(center,u,-entry.width/2),h=add(center,u,entry.width/2)
    check(Math.min(dot(sub(l,a),u),dot(sub(l,ia),u),dot(sub(b,h),u),dot(sub(ib,h),u))>.08,
      '上层门口太靠近墙角，请挪开或缩小门宽。')
    wall('a',[a,l,add(l,n,direction*upperWall),ia])
    wall('b',[h,b,ib,add(h,n,direction*upperWall)])
    const head=Math.min(2.3,clear-.08)
    check(head>=1.95,'露台门太低，请增加层高。')
    out.push(nodeSchema.parse({id:prefix+'lintel'+id,name:'上层门楣',note:'sketch-roof@1/'+r.id,
      snap:'absolute',position:v3(place(r.sketch,add(center,n,direction*upperWall/2)),bottom+head).map(round),
      rotation:[0,round(r.sketch.yaw-Math.atan2(u[1],u[0])/deg),0],
      body:{kind:'shape',shape:'box',width:entry.width,depth:upperWall,height:round(clear-head),surface:r.parameters.trim}}))
  }
  return out
}
/** Project the top of a rolled SDK prism, crop in sketch space and invert
 * that same affine map. The slope, original ridge height and thickness stay
 * fixed even when the remaining pieces no longer share a centre. */
function crop(n:Node,r:Recipe,children:Mask[],plate:number,face:boolean,rises?:Map<number,number>):Cut{
  const b=n.body
  if(!children.length||b.kind!=='shape')return {panels:[n],removed:0}
  const roll=n.rotation[2]*deg,sin=Math.sin(roll),cos=Math.cos(roll)
  const yaw=n.rotation[1]-r.sketch.yaw
  const origin=rotate(sub(horizontal(n.position),horizontal(r.sketch.origin)),-r.sketch.yaw)
  const center=add(origin,rotate([-b.height*sin,0],yaw))
  const outline=(b.area??rect([0,0],b.width,b.depth)).map(([x,z])=>add(center,rotate([x*n.scale[0]*cos,z*n.scale[2]],yaw)))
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
          if(rise>=child.height&&rises)rises.set(child.id,Math.max(rise,rises.get(child.id)??0))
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
  // A spire is counted by one panel that still contains its summit.
  // Splitting elsewhere must not clone the summit, and cropping the peak
  // itself must remove that marker entirely.
  const tagged=n.id.includes('_roof_facespire_peak')
  const summit=tagged?outline.reduce((a,b)=>local(a)[0]>local(b)[0]?a:b):undefined
  let retained=false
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
    let id=n.id
    if(summit){
      if(retained||!p.some(q=>dist(q,summit)<1e-6))id=id.replace('_roof_facespire_peak','_roof_facespire_flank')
      else retained=true
    }
    panels.push(nodeSchema.parse({...n,id:id+'_cut'+panels.length,
      scale:[unit,1,unit],
      position:v3(c,n.position[1]+x*sin).map(round),
      body:{...b,shape:'extrusion',width:round(Math.max(.005,box.width/unit)),
        depth:round(Math.max(.005,box.depth/unit)),area:vertices}}))
  }
  return {panels,removed}
}

export function makeMass(r:Recipe,input:Settings,extent:number,masses:Mass[],holes:XZ[][]=[],access:Access[]=[]):Node[]{
  const levels=massLevels(r,input,masses,holes),root=levels[0]
  const {byId,byFloor}=shafts(r,levels,access)
  // The court's floor-to-sky void is independent of tier height. Even a
  // grandchild overhang must not project into an inner opening.
  const court=holes.length?makeCourt(r,input,extent,holes):undefined
  const nodes:Node[]=[],prefix=r.id+'_roof_'
  function emit(layer:Layer,bottom:number){
    const {id,kind,points,height,children,eave}=layer
    const recipe:Recipe=id?{...r,
      sketch:{...r.sketch,points,keys:points.map((_,i)=>'p'+i)},
      parameters:{...r.parameters,kind:'solid',height,levels:1,lift:bottom-r.sketch.origin[1],roof:false,smooth:0,openings:[]}
    }:r
    const shape={eave,pitch:input.pitch,surface:input.surface}
    const basic=!id&&court?court:kind==='flat'||kind==='hip'||kind==='gable'?
      makeBasicRoof(recipe,{kind,...shape},extent):makeCurve(recipe,{kind,...shape},extent)
    const plate=basic.find(n=>n.id===prefix+'base')!.position[1]+.012
    const route=byId.get(id),cuts=byFloor.get(id)??[]
    const terrace=children.some(c=>byId.get(c.id)?.entry)
    if(route)nodes.push(...upperRoom(r,layer,route))
    else if(id){
      const box=bounds(points)
      nodes.push(nodeSchema.parse({id:prefix+'tower'+id,name:'上层 '+id,note:'sketch-roof@1/'+r.id,snap:'absolute',
        position:v3(place(r.sketch,box.center),bottom+.13).map(round),rotation:[0,r.sketch.yaw,0],
        body:{kind:'shape',shape:'extrusion',width:box.width,depth:box.depth,height:round(height-.13),
          surface:r.parameters.surface,area:points.map(q=>sub(q,box.center))}}))
    }
    // A curved roof can touch several walls at different heights. Measure
    // the complete perimeter before suggesting one usable height.
    const rises=new Map<number,number>()
    let removed=0,opened=0,deckCount=0
    for(const n of basic){
      const token=n.id.slice(prefix.length)
      if(id){
        n.id+= '_m'+id
        n.note='sketch-roof@1/'+r.id
      }
      const face=token.startsWith('face')
      if(cuts.length&&(token==='base'||token.startsWith('plate'))){
        check(n.body.kind==='shape','楼板缺少厚度。')
        n.body.height=deckThickness
        n.position[1]=round(layer.plate-deckThickness)
        const clipped=crop(n,r,cuts,plate,false)
        opened+=clipped.removed
        for(const panel of clipped.panels){
          panel.id=prefix+(id===0&&deckCount===0?'base':'deck'+id+'_'+deckCount)
          panel.name='楼板'
          nodes.push(panel)
          deckCount++
        }
      }else if(face||token.startsWith('seam')||token.startsWith('ridge')){
        if(face&&terrace)n.name='露台地面'
        const clipped=crop(n,r,children,plate,face,rises)
        if(face)removed+=clipped.removed
        nodes.push(...clipped.panels)
      }else nodes.push(n)
      check(nodes.length<=2500,'这次加层分件太多，请减少转角或分开搭建。')
    }
    for(const [id,rise] of rises)throw new RidgeHeight(id,(Math.floor(rise*10+1e-7)+1)/10)
    check(Math.abs(opened-cuts.reduce((v,c)=>v+c.area,0))<.0001,'楼梯口没有完整打通，请移动梯井。')
    check(Math.abs(removed-children.reduce((v,c)=>v+c.area,0))<.0001,'上层有一部分缺少支撑，请缩小范围。')
    for(const child of children)emit(child,plate)
  }
  emit(root,0)
  return nodes
}
