import type {FootContact} from './walk-segment.js'
import {catalog} from './library.js'
import {supportFrames} from './rest.js'
import { createNoise2D } from 'simplex-noise'
import { entrySlabs, foundation, landingHeight } from './structure.js'
import { streetSections,kerbHalfWidth } from './streets.js'
import {fitRoadbeds,type Roadbeds} from './roadbed.js'
import type { Node, World, Surface, Patch, Route, XZ, XYZ } from './model.js'
import { bounds, clamp, Curve, deg, dist2, ease, edgeDistance, horizontal, inside, lerp, localXZ, rng, rotate, routeCurve, segmentT, v3, worldXZ } from './geometry.js'

export type Road = {node:Node,route:Route,curve:Curve,width:number}
/** Default pedestrian dimensions and movement limits, in metres. */
export const walker=Object.freeze({radius:.28,step:.48,height:1.75,drop:1.15,wade:0})
export type Mask = {node:Node,patch:Patch,points:XZ[],weight:(p:XZ)=>number}
export type Sample = {y:number,paint?:Surface,amount:number,clear:boolean,protected:boolean}
export type Placed = {position:XYZ,rotation:XYZ}
export function pose(node:Node,roads:Map<string,Road>):Placed {
  const a=node.anchor
  if(!a) return {position:[...node.position],rotation:[...node.rotation]}
  const road=roads.get(a.path)
  if(!road) throw Error('缺少依附路径 '+a.path)
  const {point,yaw}=road.curve.at(a.t,a.side)
  return {
    position:[point[0]+node.position[0],node.position[1],point[1]+node.position[2]],
    rotation:[node.rotation[0],node.rotation[1]+(a.face?yaw+(a.side>=0?-90:90):0),node.rotation[2]],
  }
}

export function makeMask(node:Node,patch:Patch):Mask{
  const points=patch.area.map(p=>worldXZ(node,p))
  const {left,right,top,bottom}=bounds(points)
  return {node,patch,points,weight(p){
    if(p[0]<left||p[0]>right||p[1]<top||p[1]>bottom||!inside(p,points)) return 0
    return patch.fade===0?1:ease(0,patch.fade,edgeDistance(p,points))
  }}
}

/** Ordered brush strokes precede foundations and watercourses. Foot placement,
 * paint, roads, walk tests and export sample this same height function. */
export class Ground {
  readonly roads=new Map<string,Road>()
  readonly roadbeds?:Roadbeds
  readonly decks:Road[]=[]
  private entries:{n:Node,slabs:ReturnType<typeof entrySlabs>}[]=[]
  private platforms=new Map<string,{node:Node,half:XZ,low:number,high:number}>()
  private deckBounds=new Map<Road,ReturnType<typeof bounds>>()
  private streets=new Map<Road,ReturnType<typeof streetSections>>()
  readonly masks:Mask[]=[]
  readonly pads:{n:Node,w:number,d:number,y:number,r:number,gap:(p:XZ)=>number}[]=[]
  readonly noise:(x:number,z:number)=>number
  private banks: {road:Road,water:number,depth:number}[]=[]
  constructor(readonly world:World) {
    this.noise=createNoise2D(rng(world.seed))
    for(const node of world.nodes){
      const b=node.body
      if(b.kind==='path') {
        const curve=routeCurve(node,b)
        this.roads.set(node.id,{node,curve,route:b,width:b.width*node.scale[0]})
      }
      if(node.visible&&b.kind==='patch') this.masks.push(makeMask(node,b))
    }
    for(const road of this.roads.values()) {
      if(road.node.visible&&['road','stairs','bridge'].includes(road.route.use)){
        this.decks.push(road)
        this.deckBounds.set(road,bounds(road.curve.points))
      }
      if(!road.node.visible||road.route.use!=='river')continue
      const {node,curve,route,width}=road
      const water=node.snap==='absolute'?node.position[1]+route.height:
        Math.min(...[0,.2,.4,.6,.8,1].map(t=>this.sample(curve.at(t).point).y))-.14+node.position[1]+route.height
      this.banks.push({road,water,depth:clamp(width*.22,.48,2.8)})
    }
    for(const node of world.nodes) {
      if(!node.visible||node.snap!=='surface'||node.body.kind!=='building')continue
      const n={...node,...pose(node,this.roads)}
      const w=node.body.width*n.scale[0]*.5, d=node.body.depth*n.scale[2]*.5
      const y=this.unpadded(horizontal(n.position))
      const {reach,gap}=foundation(n,node.body)
      const r=world.terrain.gradeEntries?reach+Math.SQRT2*2.2:Math.hypot(w,d)+2.8
      this.pads.push({n,w,d,y,r,gap})
    }
    // Solve only after the original foundation heights are known. Reusing
    // the graded surface here would feed a new cut back into its own target.
    if(this.decks.some(d=>d.route.gradeLimit!==undefined)){
      this.roadbeds=fitRoadbeds(this,p=>this.unpadded(p),p=>this.foundationHeight(p))
    }
    for(const n of world.nodes)if(n.visible&&n.body.kind==='building'&&!n.rotation[0]&&!n.rotation[2])
      this.entries.push({n:{...n,...this.groundPose(n)},slabs:entrySlabs(n.body)})
    for(const n of world.nodes){
      const b=n.body
      if(!n.visible||b.kind!=='shape'||!b.walkable)continue
      if(b.shape!=='box'||n.rotation[0]||n.rotation[2])throw Error('可以站上去的地板需要用平放的方体。')
      const node={...n,...this.groundPose(n)},low=node.position[1]
      this.platforms.set(n.id,{node,half:[b.width*n.scale[0]/2,b.depth*n.scale[2]/2],low,high:low+b.height*n.scale[1]})
    }
  }
  /** The region specified by the user has scale parameter span. Geometry
   * beyond the editable tile is sampled continuously for a natural horizon. */
  raw(x:number,z:number):number {
    const t=this.world.terrain, s=t.span, h=t.relief
    if(!h||t.form==='plane') return 0
    const [a,b]=t.bearing===0?[x,z]:rotate([x,z],t.bearing)
    const u=a/s,v=b/s,f=t.frequency, n=this.noise
    const offset=n(u*2.4*f+6,v*2.4*f+3)*.078
    const r=Math.hypot(u,v), rim=ease(.21,.69,r)
    const broad=n(u*2.5*f,v*2.5*f), medium=n(u*6.5*f+24,v*6.5*f)
    const fine=n(u*16*f+9,v*16*f-12)*.034+n(u*43*f,v*43*f-4)*.009
    const rough=Math.abs(medium)*.24+Math.abs(broad)*.42+fine
    // In the old spectrum every zero crossing became a sharp crest. The
    // warped high bands had larger derivatives than the mountain itself.
    // New maps use smooth shoulders and a diminishing slope contribution
    // per octave. Scale wavelengths up on steep, compact tiles (h/s).
    let mass:number
    if(t.profile==='legacy'){
      const ridge=1-Math.abs(n(u*5.1+offset,v*4.1+broad*.2))
      const crag=(1-Math.abs(n(u*13+medium*.6,v*11+offset)))*.19+
        n(u*25+offset,v*31)*.071+Math.abs(n(u*61,v*72))*.04
      mass=rough*.53+.19+ridge**2.6*.71+crag
    }else{
      const frequency=Math.min(f,s/Math.max(1,4*h))
      let px=frequency*u+offset*.32,pz=frequency*v
      mass=.77
      for(let band=0;band<5;band++){
        const field=n(px*1.85,pz*1.85)
        mass+=.38*Math.pow(.36,band)*(.6*field+.4*(.4-field*field))
        // Rotate each octave so ridge directions do not line up.
        ;[px,pz]=[1.6*px-1.2*pz+9,1.2*px+1.6*pz-5]
      }
    }
    const mountain=rim*mass
    const edge=u+Math.sin(v*7)*.034+offset*.56
    switch(t.form){
      case 'valley': return h*((.18+mass*.69)*ease(.079,.49,Math.abs(edge))+.59*mountain+fine*.15+medium*.014)
      case 'island': return h*(.13-(.34+rough*.1)*ease(.16,.46,r+offset)+.06*broad+fine*.45+.45*ease(.08,.31,-v)*ease(.43,.19,r)*rough)
      case 'shore': return h*(.04+.15*broad*rim+.82*ease(-.19,-.52,edge)*(.45+rough)-.33*ease(.05,.37,edge)+.35*fine+.019*medium)
      case 'ridge': return h*(.74*Math.exp(-((edge/.22)**2))*(.51+rough)-.46+fine)
      case 'basin': return h*(mountain+.035*medium+fine*.42+.055*broad)
      case 'hills': return h*(broad*.22+.09*medium+fine+mountain*.75)
      case 'dunes': return h*(.18*Math.cos(u*23*f+broad*2)+.13*medium+fine*.19+.45*mountain)
    }
  }
  sample(p:XZ):Sample {
    let y=this.raw(p[0],p[1]),paint:Surface|undefined,amount=0,clear=false,protect=false
    for(const mask of this.masks) {
      const w=mask.weight(p)
      if(!w)continue
      const {patch:b,node}=mask
      switch(b.mode) {
        case 'raise': y+=b.amount*w; break
        case 'level': y=lerp(y,b.amount+node.position[1],w); break
        case 'paint': paint=b.surface;amount=w; break
        case 'water': y=lerp(y,b.amount+node.position[1]-.8,w); clear=true; break
        case 'clear': clear=true;break
        case 'protect': protect=true; break
      }
    }
    return {y,paint,amount,clear,protected:protect}
  }
  private unpadded(p:XZ){
    let y=this.sample(p).y
    for(const {road,water,depth} of this.banks){
      const d=road.curve.nearest(p).distance/(road.width*.5)
      if(d<1.48) {
        const edge=water-depth*(1-ease(.35,1,d))+.09
        y=lerp(edge,Math.max(y,water+.12),ease(.93,1.48,d))
      }
    }
    return y
  }
  height(p:XZ):number{
    const source=this.foundationHeight(p)
    return this.roadbeds?this.roadbeds.height(p,source):source
  }
  private foundationHeight(p:XZ){
    let y=this.unpadded(p)
    let total=0,level=0,amount=0
    for(const pad of this.pads){
      const {n,r}=pad
      if(dist2(p,horizontal(n.position))>r*r)continue
      if(!this.world.terrain.gradeEntries){
        const [u,v]=localXZ(n,p)
        const margin=Math.max(Math.abs(u)*n.scale[0]-pad.w,Math.abs(v)*n.scale[2]-pad.d)
        if(margin<2.2)y=lerp(pad.y,y,ease(.12,2.2,margin))
        continue
      }
      // A coordinate transformed to a rotated tread edge may round just
      // outside. Use the same tolerance as support at the nose of a step.
      const margin=pad.gap(p)
      if(margin<=1e-8)return pad.y
      if(margin>=2.2)continue
      // A flat shoulder spans an ordinary ground triangle beyond each tread.
      // Where shoulders overlap, approach the nearest edge continuously.
      // The last building in the document must not win the entire slope.
      const strength=1-ease(.6,2.2,margin)
      const weight=strength/(margin*margin)
      total+=weight
      level+=weight*pad.y
      amount=Math.max(amount,strength)
    }
    return total>0?lerp(y,level/total,amount):y
  }
  waterAt(p:XZ) {
    const lake=this.world.terrain.water
    for(const {road,water} of this.banks) if(road.curve.nearest(p).distance<road.width/2)return water
    for(const mask of this.masks) if(mask.patch.mode==='water'&&mask.weight(p))return mask.patch.amount+mask.node.position[1]
    return lake
  }
  /** Continuous terrain-following street surface used by the deck query,
   * junction trim, renderer and downstream mesh exporter. */
  streetHeight(road:Road,p:XZ){
    const {node,route}=road
    return (node.snap==='surface'?this.height(p):0)+node.position[1]+route.height+.055
  }
  roadHeight(road:Road,t:number,side=0):number {
    const {node,route,curve}=road
    const offset=node.position[1]+route.height
    if(route.use==='river') return this.banks.find(b=>b.road===road)!.water
    if(route.use==='bridge'||route.use==='stairs') {
      const start=curve.points[0], end=curve.points[curve.points.length-1]
      const y=node.snap==='surface'?lerp(this.height(start),this.height(end),t):0
      return y+offset+.07+(route.use==='bridge'?Math.sin(t*Math.PI)*Math.min(1.2,curve.length*.055):0)
    }
    return this.streetHeight(road,curve.at(t,side).point)
  }
  private supports?:Map<string,Node>
  supported(node:Node):Node {
    if(!node.rest)return node
    this.supports??=supportFrames(this.world.nodes,catalog(this.world),n=>this.groundPose(n))
    const frame=this.supports.get(node.id)
    if(!frame)throw Error('请先把「'+node.name+'」和支撑物一起放进场景。')
    return frame
  }
  groundPose(node:Node):Placed {
    if(node.rest){
      const n=this.supported(node)
      return {position:[...n.position],rotation:[...n.rotation]}
    }
    const out=pose(node,this.roads)
    if(node.snap==='surface'){
      let y=this.height(horizontal(out.position))
      if(node.anchor) {
        const {path,t,side}=node.anchor, road=this.roads.get(path)!
        if(Math.abs(side)<road.width*.5&&road.node.visible) y=this.roadHeight(road,t,side)
      }
      out.position[1]+=y
    }
    return out
  }
  slope([x,z]:XZ){
    return Math.atan(Math.hypot(this.height([x+.5,z])-this.height([x-.5,z]),this.height([x,z+.5])-this.height([x,z-.5])))/deg
  }
  /** Geometry for the visible road and its raised edge is shared with
   * ground queries. Cache only the roads that actually need it. */
  sections(road:Road){
    let value=this.streets.get(road)
    if(!value)this.streets.set(road,value=streetSections(this,road,walker.step))
    return value
  }
  /** Signed clearance (m) to the editable XZ square, measured over all
   * street and coping triangle vertices. Zero touches the closed edge. */
  streetMargin(road:Road){
    const {cells,tops}=this.sections(road)
    let reach=0
    for(const {a,b} of cells){
      for(const [x,z] of [a.center,b.center,a.edge,b.edge])reach=Math.max(reach,Math.abs(x),Math.abs(z))
    }
    for(const top of tops.values())for(const [x,,z] of top)reach=Math.max(reach,Math.abs(x),Math.abs(z))
    return this.world.terrain.span/2-reach
  }
  /** The visible ribbon ends in a straight cut. A bare distance-to-curve
   * query invents semicircular caps and blocks a ramp approaching a landing.
   * Follow the lateral sample used by the renderer on sloping terrain. */
  deckAt(road:Road,p:XZ,edges=true) {
    const b=this.deckBounds.get(road),radius=road.width/2
    const border=edges&&road.route.use==='road'&&road.route.border
    const reach=radius+(border?kerbHalfWidth+.001:0)
    if(!b||p[0]<b.left-reach||p[0]>b.right+reach||p[1]<b.top-reach||p[1]>b.bottom+reach)return
    const hit=road.curve.nearest(p,road.route.use==='road')
    if(hit.distance>reach)return
    const kerb=border?this.sections(road).height(p):undefined
    if(hit.distance>radius&&kerb===undefined)return
    const {point,right}=road.curve.at(hit.t)
    const dx=p[0]-point[0],dz=p[1]-point[1]
    const pts=road.curve.points
    if(road.route.use!=='road'&&(hit.t===0||hit.t===1)&&dist2(pts[0],pts.at(-1)!)>=1e-12){
      const forward=-dx*right[1]+dz*right[0]
      if((hit.t===0?-forward:forward)>1e-6)return
    }
    const side=dx*right[0]+dz*right[1]
    // A bridge can be the only support above a river or valley. The full
    // footprint must fit between its nominal edges. Project along the local
    // normal so a straight-cut end does not subtract longitudinal clearance.
    const support=road.route.use==='bridge'?radius-Math.abs(side):Infinity
    const y=kerb??(road.route.use==='road'?this.streetHeight(road,p):this.roadHeight(road,hit.t,side))
    return {...hit,side,support,y,kerb:kerb!==undefined}
  }
  /** A foot approaching a step overlaps its rim before the centre enters.
   * A query at ground level must not bypass an entire raised platform. */
  stepEdge(id:string,p:XZ,feet:number,step:number){
    const surface=this.platforms.get(id)
    return !!surface&&surface.high<=feet+step&&outside(surface,p)
  }
  isPlatform(id:string){return this.platforms.has(id)}
  /** Select the highest reachable floor and the first deck above it.
   * A walker below an overpass must stay below and have room to stand. */
  walkSpace(p:XZ,previous=Infinity,step=.5,contact?:FootContact) {
    if(contact){contact.owner=this;contact.level=undefined}
    const terrain=this.height(p)
    let floor=terrain,ceiling=Infinity,support=Infinity
    for(const {n,slabs} of this.entries){
      if(n.body.kind!=='building')continue
      const y=landingHeight(n,n.body,p,slabs)
      if(y!==undefined&&y>floor){
        floor=y
        if(contact){contact.owner=n;contact.level=y}
      }
    }
    for(const s of this.platforms.values()){
      if(outside(s,p))continue
      if(s.high>previous+step)ceiling=Math.min(ceiling,s.low)
      else if(s.high>=floor){
        floor=s.high;support=Infinity
        if(contact){contact.owner=s;contact.level=floor}
      }
    }
    for(const road of this.decks){
      const hit=this.deckAt(road,p)
      if(!hit)continue
      if(hit.y>previous+step)ceiling=Math.min(ceiling,hit.y)
      else if(hit.y>floor){
        floor=hit.y
        support=hit.support
        if(contact){contact.owner=hit.kerb?this.sections(road):road;contact.level=undefined}
      }else if(hit.y===floor)support=Math.max(support,hit.support)
    }
    // A level approach is still supported by the bank. Do not reject
    // a turn at the end of a bridge merely because the centre touches
    // one outer corner of the deck before it turns onto the centreline.
    return {floor,ceiling,support:floor-terrain>step?support:Infinity}
  }
  floor(p:XZ,previous=Infinity,step=.5) {
    return this.walkSpace(p,previous,step).floor
  }
}

function outside(s:{node:Node,half:XZ},[x,z]:XZ){
  const [u,v]=rotate([x-s.node.position[0],z-s.node.position[2]],-s.node.rotation[1])
  return Math.abs(u)>s.half[0]+1e-8||Math.abs(v)>s.half[1]+1e-8
}
