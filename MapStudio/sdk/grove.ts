import {createNoise2D} from 'simplex-noise'
import type {Compiled,PlacedNode,overlaps} from './compiler.js'
import {bounds,dist2,ease,edgeDistance,hash,horizontal,inside,lerp,rng,rotate,v3} from './geometry.js'
import type {Item} from './library.js'
import type {Node,Scatter,XZ} from './model.js'
import {propBox} from './prop-bounds.js'
import {foundation} from './structure.js'

type Disc={p:XZ,r:number}
type Level={cell:number,bins:Map<string,Disc[]>,all:Disc[]}

/** Spatial hash in horizontal metres. Separate powers of two keep a large
 * rock from turning all the smaller plants into one quadratic search. */
class Discs{
  private levels=new Map<number,Level>()
  add(p:XZ,r:number){
    const cell=2**Math.ceil(Math.log2(Math.max(.05,r*2)))
    let level=this.levels.get(cell)
    if(!level)this.levels.set(cell,level={cell,bins:new Map(),all:[]})
    const key=Math.floor(p[0]/cell)+','+Math.floor(p[1]/cell)
    let bin=level.bins.get(key)
    if(!bin)level.bins.set(key,bin=[])
    const d={p,r}
    bin.push(d)
    level.all.push(d)
  }
  blocked(p:XZ,r:number,spacing=0,otherScale=1){
    const touches=(q:Disc)=>dist2(p,q.p)<Math.max(spacing,r+q.r*otherScale)**2
    for(const {cell,bins,all} of this.levels.values()){
      const reach=Math.max(spacing,r+otherScale*cell/2)
      const x0=Math.floor((p[0]-reach)/cell),x1=Math.floor((p[0]+reach)/cell)
      const z0=Math.floor((p[1]-reach)/cell),z1=Math.floor((p[1]+reach)/cell)
      if((x1-x0+1)*(z1-z0+1)>all.length){
        if(all.some(touches))return true
      }else for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++){
        if(bins.get(i+','+j)?.some(touches))return true
      }
    }
    return false
  }
}

type Patch={x:number,z:number,c:number,s:number,rx:number,rz:number,asset:number}

/** Distort the boundaries of overlapping patches. The patch sets a local
 * majority, not a rigid species assignment. All lengths are in metres in
 * the rotated brush frame, after applying its horizontal scale. */
function communities(seed:number,clump:number,count:number){
  const noise=createNoise2D(rng(seed+':warp'))
  const patches=new Map<string,Patch>()
  const pitch=1.8
  function patch(i:number,j:number){
    const key=i+','+j
    let p=patches.get(key)
    if(!p){
      const random=rng(seed+':patch:'+key),angle=random()*Math.PI
      p={x:(i+random()*.66-.33)*pitch,z:(j+random()*.66-.33)*pitch,
        c:Math.cos(angle),s:Math.sin(angle),rx:1.02+random()*.44,rz:.65+random()*.39,
        asset:Math.floor(random()*count)}
      // The cache is only an optimisation. Sparse brushes with a tiny
      // clump size can visit nine previously unseen cells at every sample.
      if(patches.size>=32768)patches.clear()
      patches.set(key,p)
    }
    return p
  }
  return (dx:number,dz:number)=>{
    const u=dx/clump,v=dz/clump
    const x=u+.22*noise(u*.72,v*.72),z=v+.22*noise(u*.72+27,v*.72-19)
    const col=Math.round(x/pitch),row=Math.round(z/pitch)
    let nearest=Infinity,dominant=0
    for(let i=col-1;i<=col+1;i++)for(let j=row-1;j<=row+1;j++){
      const p=patch(i,j),a=x-p.x,b=z-p.z
      const d=((a*p.c+b*p.s)/p.rx)**2+((b*p.c-a*p.s)/p.rz)**2
      if(d<nearest){nearest=d;dominant=p.asset}
    }
    const detail=noise(2.4*u+9,2.4*v+13)
    return {density:1-ease(.43,1.08,Math.sqrt(nearest)+.13*detail),dominant}
  }
}

// Preserve the larger of the nominal planting radius and the measured
// horizontal half diagonal of a complete static variant.
function extent(item:Item,variant:number,scale:number){
  const b=item.bounds?.length?item.bounds[variant%item.bounds.length]:undefined
  return scale*Math.max(item.radius,b?item.height*Math.hypot(b.width,b.depth)/2:0)
}

/** Prepare once per compiled snapshot, after manual props and legacy scatter.
 * Ordinary plants reserve space for other plants even when non-colliding.
 * Never insert those planting envelopes in the player's collision list. */
export function groveSampler(site:Compiled,intersects:typeof overlaps,legacyClearance:number){
  const {ground,library}=site
  const occupied=new Discs(),legacy=new Discs()
  const pads:ReturnType<typeof foundation>[]=[]
  for(const n of site.objects){
    const b=n.body
    if(b.kind==='building')pads.push(foundation(n,b))
    if(b.kind!=='prop')continue
    const item=library.get(b.asset)!,box=propBox(n,item)
    const nominal=item.radius*(b.height??item.height)/item.height*Math.max(n.scale[0],n.scale[2])
    const p=horizontal(n.position)
    occupied.add(p,box?Math.max(nominal,Math.sqrt(dist2(p,box.center))+Math.hypot(...box.half)):nominal)
    if(n.sample!==undefined)legacy.add(p,nominal+legacyClearance)
  }
  const obstacles=site.obstacles.filter(o=>site.byId.get(o.id)?.body.kind==='shape')
  const masks=ground.masks.filter(m=>['protect','clear','water'].includes(m.patch.mode))
    .map(m=>({points:m.points,box:bounds(m.points)}))
  const routes=[...ground.roads.values()].filter(r=>r.node.visible)
  const {span,water}=site.world.terrain

  function available(p:XZ,r:number,b:Scatter){
    if(Math.max(Math.abs(p[0]),Math.abs(p[1]))+r>span/2||occupied.blocked(p,r))return false
    for(const {points,box} of masks){
      if(p[0]+r<box.left||p[0]-r>box.right||p[1]+r<box.top||p[1]-r>box.bottom)continue
      if(inside(p,points)||edgeDistance(p,points)<=r)return false
    }
    for(const road of routes){
      if(!b.avoidRoads&&road.route.use!=='river')continue
      if(road.curve.nearest(p).distance<road.width/2+r+.32)return false
    }
    if(pads.some(pad=>pad.gap(p)<=r))return false
    if(obstacles.some(o=>intersects(o,p,r)))return false
    if(water!==null){
      if(ground.height(p)<water+.04)return false
      for(let i=0;i<8;i++){
        const angle=i*Math.PI/4
        if(ground.height([p[0]+r*Math.cos(angle),p[1]+r*Math.sin(angle)])<water+.04)return false
      }
    }
    return ground.slope(p)<=b.maxSlope
  }

  return (source:Node,b:Scatter)=>{
    const {abundance,clump}=b.grove!
    const shape=b.area.map(([x,z]):XZ=>[x*source.scale[0],z*source.scale[2]])
    const box=bounds(shape),cell=Math.max(b.spacing,Math.sqrt(100/b.density))
    const cols=Math.ceil(box.width/cell),rows=Math.ceil(box.depth/cell)
    if(cols*rows>50000)throw Error('「'+source.name+'」群落候选点超过 5 万，请缩小圈画范围、降低密度或增大间距。')
    const community=communities(b.seed,clump,b.assets.length)
    const excluded=new Set(b.excluded),reserved=new Discs()
    const result:PlacedNode[]=[]
    // Fix the full population BEFORE applying exclusions and abundance.
    // Thinning an earlier slot cannot push a neighbour into a vacated gap.
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const sample=i+j*cols,random=rng(b.seed+':grove:'+sample)
      const q:XZ=[box.left+(i+random())*cell,box.top+(j+random())*cell]
      if(!inside(q,shape))continue
      const {density,dominant}=community(q[0]-box.center[0],q[1]-box.center[1])
      if(random()>=density)continue
      const asset=b.assets[random()<.88?dominant:Math.floor(random()*b.assets.length)]
      const item=library.get(asset)!
      const size=lerp(b.minScale,b.maxScale,.8*random()+.2*density)
      const id=source.id+'__'+sample
      const variant=hash(id)%(item.variants?.length||3)
      const radius=extent(item,variant,size)
      if(edgeDistance(q,shape)<radius||reserved.blocked(q,radius,b.spacing))continue
      reserved.add(q,radius)
      const [x,z]=rotate(q,source.rotation[1])
      const p:XZ=[x+source.position[0],z+source.position[2]]
      if(!available(p,radius,b))continue
      // Extracting a solid turns it into a manual obstacle evaluated before
      // legacy scatter. Preserve its extra margin now. Old box tests expand
      // both axes, so the extra diagonal clearance can be sqrt(2) times as big.
      if(item.solid&&legacy.blocked(p,radius,0,item.bounds?.length?Math.SQRT2:1))continue
      occupied.add(p,radius)
      if(excluded.has(sample)||random()>=abundance)continue
      const y=source.snap==='surface'?ground.height(p):0
      result.push({...source,id,sourceId:source.id,sample,name:item.name+' '+(sample+1),
        body:{kind:'prop',asset,solid:item.solid,variant},position:v3(p,y+source.position[1]),
        rotation:[0,source.rotation[1]+random()*360,0],scale:[size,size,size]})
    }
    if(!result.length&&abundance&&excluded.size===0)
      site.notes.push('「'+source.name+'」没有留下可放置的样本，请扩大圈画范围或检查坡度、间距和遮挡。')
    return result
  }
}
