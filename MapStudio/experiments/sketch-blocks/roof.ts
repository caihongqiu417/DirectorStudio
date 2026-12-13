import {z} from 'zod'
import {add,AssemblyBook,check,dot,place,spans,strip,type Recipe} from '../../sdk/assembly-query.js'
import {bounds,deg,dist,edgeDistance,mid,nodeSchema,patternStations,polygonArea,rotate,v3,
  type Node,type Op,type Surface,type World,type XZ} from '../../sdk/index.js'
import {evalAt,left,planesFor,signed,sub,unit} from './pitches.js'
import {makeCurve} from './curve.js'
import {makeCourt} from './court.js'
import {makeMass} from './mass.js'
import {stairParts,stairPlan} from './stairs.js'

const basicSchema=z.strictObject({
  kind:z.enum(['hip','gable','flat']),pitch:z.number().min(8).max(45),
  eave:z.number().min(0).max(1.2),surface:z.enum(['slate','terracotta']),
})
const loop=z.array(z.tuple([z.number().finite(),z.number().finite()])).min(3).max(96)
const styles=z.enum(['hip','gable','flat','dome','vault','swept','spire'])
const block=z.strictObject({points:loop,height:z.number().min(.6).max(40),kind:styles,
  stairs:z.enum(['auto','straight','turn']).optional(),variant:z.number().int().min(0).max(9999).optional()})
const schema=basicSchema.extend({
  kind:styles,openCeiling:z.boolean().optional(),
  holes:z.array(loop).max(12).optional(),masses:z.array(block).max(12).optional()
})
export type Mass=z.infer<typeof block>
export type Roof=z.infer<typeof schema>
export const standard:Roof={kind:'hip',pitch:29,eave:.38,surface:'slate'}
const tag='sketch-roof@1/'
const prefix=(id:string)=>id+'_roof_'
export function owner(n?:Node){
  return n?.note.startsWith(tag)?n.id.match(/^(asm_[a-z0-9]{16})_roof_/)?.[1]:undefined
}
export function roofOf(world:World,id:string){
  const base=world.nodes.find(n=>n.id===prefix(id)+'base'&&owner(n)===id)
  if(!base)return null
  let raw=base.note.slice(tag.length)
  if(raw.startsWith('!')){
    const chunks=new Map<number,string>()
    for(const n of world.nodes)if(owner(n)===id){
      const match=/^!(\d+)\/(\d+)\/(.*)$/.exec(n.note.slice(tag.length))
      if(match)chunks.set(+match[1],match[3])
    }
    const count=Number(raw.split('/')[1])
    check(count===chunks.size&&count<=512,'屋面记录不完整，请重新打开保存的工程。')
    raw=Array.from({length:count},(_,i)=>chunks.get(i)).join('')
  }
  return schema.parse(JSON.parse(raw))
}
// SDK notes hold 256 characters. Put long outlines on generated parts so
// older readers still see standard shapes. Order in world.nodes is immaterial.
function stamp(r:Recipe,spec:Roof,nodes:Node[]){
  const base=nodes.find(n=>n.id===prefix(r.id)+'base')
  check(base,'缺少屋面底板。')
  const raw=JSON.stringify(spec),chunks=raw.match(/.{1,220}/g)!
  check(chunks.length<=nodes.length&&chunks.length<=512,'轮廓记录过长，请简化转角。')
  // An edit to an upper storey must not dirty a locked courtyard wall.
  // Keep parameter fragments on ceiling panels and roof skin only.
  const order=[base,...nodes.filter(n=>n.id.startsWith(prefix(r.id)+'plate')||n.id.startsWith(prefix(r.id)+'deck')),
    ...nodes.filter(n=>n.id.startsWith(prefix(r.id)+'face'))]
  check(chunks.length<=order.length,'屋顶记录过长，请简化上层轮廓。')
  for(const n of nodes)n.note=tag+r.id
  for(const [i,n] of order.entries()){
    n.note=tag+(i>=chunks.length?r.id:chunks.length===1?raw:'!'+i+'/'+chunks.length+'/'+chunks[i])
  }
  return nodes
}
export const names={hip:'多坡顶',gable:'双坡顶',flat:'平屋顶',dome:'穹顶',vault:'拱顶',swept:'弧檐',spire:'尖顶',terrace:'露台'}
export const canCover=(r:Recipe)=>r.sketch.closed&&['wall','solid'].includes(r.parameters.kind)
export type BasicRoof={kind:'hip'|'gable'|'flat',pitch:number,eave:number,surface:'slate'|'terracotta'}

// Store ordinary standalone SDK prisms. The saved contact list enables
// accurate inclined overhead sections in the existing public compiler.
export class RoofBook extends AssemblyBook{
  override save(){
    const data=super.save()
    const ids=new Map(data.manifest.loose.map(m=>[m.id,m]))
    for(const n of data.world.nodes)if(owner(n)){
      const walkable=n.name==='楼板'||n.name==='露台地面'||n.id.includes('_roof_tread')
      const overhead=!walkable&&!/_roof_(courtwall|upperwall|guard)/.test(n.id)
      ids.set(n.id,{id:n.id,walkable,overhead})
    }
    data.manifest.loose=[...ids.values()]
    return data
  }
}

export function makeRoof(r:Recipe,input:Roof,extent:number){
  const spec=schema.parse(input)
  const {kind,holes,masses,openCeiling,...rest}=spec
  if(openCeiling)check(!masses?.length&&r.parameters.levels===1&&r.parameters.kind==='wall'&&!r.parameters.roof,
    '挑空只适用于没有上层的单层外墙。')
  if(masses?.length){
    const flights=stairPlan(r,spec)
    const parts=makeMass(r,{kind,...rest},extent,masses,holes,flights.map(f=>f.access))
    parts.push(...flights.flatMap(f=>stairParts(r,f)))
    return stamp(r,spec,parts)
  }
  const shape={kind,openCeiling,...rest}
  if(holes?.length)return stamp(r,spec,makeCourt(r,shape,extent,holes))
  if(kind==='dome'||kind==='vault'||kind==='swept'||kind==='spire'){
    return stamp(r,spec,makeCurve(r,{...shape,kind},extent))
  }
  if(openCeiling){
    const nodes=makeBasicRoof(r,{kind,...rest},extent)
    const band=nodes.find(n=>n.id===prefix(r.id)+'band0')!
    band.id=prefix(r.id)+'base'
    return stamp(r,spec,nodes.filter(n=>n.name!=='顶板'))
  }
  return stamp(r,spec,makeBasicRoof(r,{kind,...rest},extent))
}
function rings(r:Recipe,eave:number,extent:number){
  const s=r.sketch,p=r.parameters
  check(canCover(r),'请先把墙围起来。')
  const lip=p.kind==='wall'?p.thickness/2:0
  const perimeter=spans(r,p.kind==='solid'?.001:lip)
  const offset=(d:number)=>{
    const direction=signed(s.points)>0?0:3
    const outline=perimeter.map(e=>strip(e,0,e.length,d)[direction])
    for(let i=0;i<outline.length;i++){
      const next=outline[(i+1)%outline.length]
      check(dot(sub(next,outline[i]),perimeter[i].axis)>.01,'凹角放不下屋檐，请缩短出檐。')
    }
    if(direction)outline.reverse()
    patternStations(outline,true,3,'inward')
    return outline
  }
  const wall=offset(lip),ring=offset(lip+eave)
  check(ring.length<=96,'请先简化到 96 条直边以内，圆角可以降低平滑度。')
  check(ring.every(pt=>place(s,pt).every(q=>Math.abs(q)<extent/2-.1)),'屋檐超出场地，请缩短出檐。')
  return {wall,ring}
}
export function fitEave(r:Recipe,extent:number){
  for(let n=Math.round(standard.eave*50);n>=0;n--){
    try{rings(r,n/50,extent);return n/50}catch(e){if(!n)throw e}
  }
  return 0
}
export function makeBasicRoof(r:Recipe,input:BasicRoof,extent:number){
  const spec=basicSchema.parse(input),s=r.sketch,p=r.parameters
  const {wall,ring}=rings(r,spec.eave,extent)
  const pitch=spec.kind==='flat'?0:Math.tan(spec.pitch*deg)
  const faces=planesFor(ring,spec.kind)
  const cap=p.roof?Math.min(.18,p.thickness*.55)*(p.kind==='wall'?1.55:1):0
  const y=s.origin[1]+p.lift+p.height*p.levels+cap
  const base=y+.22,skin=.115
  const nodes:Node[]=[]
  const round=(v:number)=>+v.toFixed(8)
  function piece(token:string,name:string,position:XZ,low:number,yaw:number,roll:number,
    width:number,depth:number,height:number,surface:Surface,area?:XZ[]){
    check(nodes.length<2500,'屋面分件太多，请减少转折或缩小跨度。')
    const note=tag+(token==='base'?JSON.stringify(spec):r.id)
    nodes.push(nodeSchema.parse({id:prefix(r.id)+token,name,note,snap:'absolute',
      position:v3(place(s,position),low).map(round),rotation:[0,round(yaw+s.yaw),round(roll)],
      body:{kind:'shape',shape:area?'extrusion':'box',width:round(Math.max(width,.005)),
        depth:round(Math.max(depth,.005)),height:round(height),surface,
        ...(area?{area:area.map(q=>q.map(round))}:{})}}))
  }
  function beam(token:string,name:string,a:XZ,b:XZ,h1:number,h2:number,w:number,h:number,surface:Surface){
    if(dist(a,b)<.02)return
    const [x,z]=sub(b,a),yaw=-Math.atan2(z,x)/deg
    const angle=Math.atan2(h2-h1,dist(a,b))
    const center=add(mid(a,b),unit(a,b),h*Math.sin(angle)/2)
    piece(token,name,center,(h1+h2-h*Math.cos(angle))/2,yaw,angle/deg,Math.hypot(h1-h2,dist(a,b)),w,h,surface)
  }
  // The ceiling doubles as the persistent parent of this editable roof.
  const box=bounds(wall)
  piece('base','顶板',box.center,y-.012,0,0,box.width,box.depth,.155,'wood',wall.map(q=>sub(q,box.center)))
  const emitted=new Set<string>()
  const pointKey=(q:XZ)=>q.map(a=>a.toFixed(5)).join('/')
  const rise=(face:typeof faces[number],q:XZ)=>base+pitch*evalAt(face.plane,q)
  const ceilingAt=(q:XZ)=>{
    // Multi-pitch roof uses the nearest finite eave. Gables use the two
    // parallel eave planes, including at oblique end walls.
    if(spec.kind==='gable')return Math.min(...faces.map(f=>rise(f,q)))
    if(!pitch)return base
    let d=Infinity
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length],u=unit(a,b),v=sub(q,a)
      d=Math.min(d,Math.max(Math.abs(dot(left(u),v)),-dot(u,v),dot(u,v)-dist(a,b)))
    }
    return base+pitch*d
  }
  for(const [i,face] of faces.entries()){
    const {ring:pts,plane:f}=face
    const area=polygonArea(pts)
    check(area>=.0001,'有屋面小于一平方厘米，请改用双坡顶或调整出檐。')
    // Orient local +X uphill. Undo foreshortening and offset the BOTTOM
    // centre so the upper surface lands exactly on the shared ridge.
    const n:XZ=pitch?f.n:[1,0],yaw=-Math.atan2(n[1],n[0])/deg,angle=Math.atan(pitch)
    const cos=Math.cos(angle),sin=Math.sin(angle)
    const local=pts.map(v=>rotate(v,-yaw)),{center,width,depth}=bounds(local)
    const c=rotate(center,yaw)
    const outline=local.map(([x,z]):XZ=>[(x-center[0])/cos,z-center[1]])
    piece('face'+i,'屋面',add(c,n,skin*sin),rise(face,c)-skin*cos,yaw,angle/deg,width/cos,depth,skin,spec.surface,outline)
    for(let j=0;j<pts.length;j++){
      const a=pts[j],b=pts[(j+1)%pts.length],m=mid(a,b)
      const k=[pointKey(a),pointKey(b)].sort().join(':')
      if(emitted.has(k))continue
      emitted.add(k)
      const edge=edgeDistance(m,ring)<1e-5
      const h1=rise(face,a),h2=rise(face,b)
      if(edge){
        beam('lip'+i+'_'+j,'檐口',a,b,h1-.065,h2-.065,.09,.17,'wood')
        beam('drip'+i+'_'+j,'封檐',a,b,h1+.008,h2+.008,.125,.055,'metal')
        if(!pitch)beam('rim'+i+'_'+j,'女儿墙',a,b,h1+.16,h2+.16,.16,.32,'plaster')
      }else{
        const valley=dot(left(unit(a,b)),n)>0
        beam('ridge'+i+'_'+j,valley?'天沟':'屋脊',a,b,h1+.016,h2+.016,valley?.08:.16,valley?.05:.12,'metal')
      }
    }
    // Place standing seams on each connected scan interval only. A gap
    // in a concave face is not a strip of roof.
    if(!pitch)continue
    const lanes=Math.min(48,Math.ceil(depth/.73))
    for(let lane=1;lane<lanes;lane++){
      const z=center[1]-depth/2+depth*lane/lanes
      const xs:number[]=[]
      local.forEach(([ax,az],j)=>{
        const [bx,bz]=local[(j+1)%local.length]
        if((az>z)!==(bz>z))xs.push(ax+(bx-ax)*(z-az)/(bz-az))
      })
      xs.sort((a,b)=>a-b)
      for(let j=0;j+1<xs.length;j+=2){
        if(xs[j+1]-xs[j]<.34)continue
        const a=rotate([xs[j]+.065,z],yaw),b=rotate([xs[j+1]-.065,z],yaw)
        beam('seam'+i+'_'+lane+'_'+j,'屋面压条',a,b,rise(face,a)+.01,rise(face,b)+.01,.032,.038,spec.surface)
      }
    }
  }
  // Close the vertical gap between the plate and the underside of the
  // roof. Split where the gable ridge crosses a wall (including concavities).
  for(let i=0;i<wall.length;i++){
    const a=wall[i],b=wall[(i+1)%wall.length],slope=spec.kind==='gable'?pitch*dot(unit(a,b),faces[0].plane.n):0
    const t=Math.abs(slope)>1e-7?.5+(ceilingAt(b)-ceilingAt(a))/(2*Math.abs(slope)*dist(a,b)):0
    const line=t>.001&&t<.999?[a,mid(a,b,t),b]:[a,b]
    for(let j=1;j<line.length;j++){
      const l=line[j-1],q=line[j],len=dist(l,q)
      if(len<.005)continue
      const start=y+.13,hi=ceilingAt(l)-start-.07,end=ceilingAt(q)-start-.07
      const tangent=unit(l,q),inward=left(tangent)
      const yaw=Math.atan2(tangent[0],tangent[1])/deg
      // Roll by 90°: local X rises, Z follows the wall, Y points inward.
      const area:XZ[]=[[0,-len/2],[hi,-len/2],[end,len/2],[0,len/2]]
      piece('end'+i+'_'+j,'山墙',add(mid(l,q),inward,-.001),start,yaw,90,Math.max(hi,end),len,.10,'plaster',area)
    }
    beam('band'+i,'檐梁',a,b,y+.075,y+.075,.085,.15,'wood')
  }
  return nodes
}

export function roofChanges(world:World,r:Recipe,spec:Roof|null):Op[]{
  const prior=world.nodes.filter(n=>owner(n)===r.id)
  const old=new Map(prior.map(n=>[n.id,n]))
  const next=spec?makeRoof(r,spec,world.terrain.span):[]
  const ops:Op[]=[]
  for(const node of next){
    const before=old.get(node.id)
    if(!before)ops.push({op:'insert',node})
    else if(JSON.stringify({...before,locked:false})!==JSON.stringify(node))ops.push({op:'replace',node})
    old.delete(node.id)
  }
  for(const id of old.keys())ops.push({op:'delete',id})
  return ops
}
