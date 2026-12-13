import type {Compiled,Obstacle} from './compiler.js'
import type {Node,XZ,XYZ} from './model.js'
import type {Item} from './library.js'
import {clamp,deg,rotate} from './geometry.js'
import {crosses} from './layout.js'
import {propBox} from './prop-bounds.js'
import {restPose,supportScale,supportSurfaces} from './rest.js'

type Library=ReadonlyMap<string,Item>
type Side='left'|'center'|'right'|'back'|'front'|'any'|'row'
// Keep the parent's axes but use physical metres throughout the search.
// Only the final stored position is divided by the support scale.
type Top={x:number,z:number,y:number,w:number,d:number}
type Volume=Obstacle&{span:XZ,entry:number}
const margin=.002,contact=.002,eps=1e-8

function independent(n:Node){
  if(n.body.kind!=='prop'||('sample' in n&&n.sample!==undefined))
    throw Error('「'+n.name+'」需要是独立模型，请先提取散布实例。')
  if(n.rotation[0]||n.rotation[2])throw Error('「'+n.name+'」需要保持直立，请先取消倾斜。')
  return n.body
}

function table(parent:Node,library:Library){
  const b=independent(parent),scale=supportScale(parent,library)
  const item=library.get(b.asset)!,surfaces=supportSurfaces(parent,library)
  if(!surfaces.length)throw Error('「'+parent.name+'」没有量测到可承托物品的台面，请换一个模型。')
  const bounds=item.bounds?.length?item.bounds[(b.variant??0)%item.bounds.length]:undefined
  if(bounds&&surfaces.some(({center:[x,y,z],width,depth})=>y>1+eps||y<bounds.low-eps||
    Math.abs(x)+width/2>bounds.width/2+eps||Math.abs(z)+depth/2>bounds.depth/2+eps))
    throw Error('「'+parent.name+'」记录的台面超出模型包围盒，请重新量测。')
  const [sx,sy,sz]=scale.map(s=>s*item.height)
  const planes=surfaces.map(({center:[x,y,z],width,depth}):Top=>
    ({x:x*sx,y:y*sy,z:z*sz,w:width*sx/2,d:depth*sz/2}))
  const rx=Math.max(...planes.map(t=>Math.abs(t.x)+t.w)),rz=Math.max(...planes.map(t=>Math.abs(t.z)+t.d))
  return {planes,scale,rx,rz}
}

function box(n:Node,library:Library,child=true):Obstacle{
  const b=child?independent(n):n.body
  if(b.kind!=='prop')throw Error('只有独立模型可以放上台面。')
  const item=library.get(b.asset)
  if(!item)throw Error('缺少「'+n.name+'」的素材。')
  const measured=propBox(n,item)
  if(child&&measured&&Math.min(...measured.half)<=0)
    throw Error('「'+n.name+'」的底面没有面积，请换用有厚度的模型。')
  if(measured)return measured
  if(child&&item.source==='procedural')throw Error('「'+n.name+'」没有可量测的底面，请换用静态模型。')
  const h=b.height??item.height,r=item.radius*h/item.height
  const [x,y,z]=n.position
  return {id:n.id,center:[x,z],yaw:n.rotation[1],half:[r*n.scale[0],r*n.scale[2]],round:false,low:y,high:y+h*n.scale[1]}
}

function volume(b:Obstacle):Volume{
  const a=b.yaw*deg,s=Math.abs(Math.sin(a)),c=Math.abs(Math.cos(a)),[w,d]=b.half
  return {...b,entry:0,span:b.round?[w,w]:[c*w+s*d,s*w+c*d]}
}

function relative(parent:Node,b:Obstacle){
  const [x,y,z]=parent.position,yaw=parent.rotation[1]
  return volume({...b,center:rotate([b.center[0]-x,b.center[1]-z],-yaw),yaw:b.yaw-yaw,low:b.low-y,high:b.high-y})
}

function clash(a:Volume,b:Volume,gap:number){
  if(a.low>=b.high+gap-eps||b.low>=a.high+gap-eps)return false
  const dx=b.center[0]-a.center[0],dz=b.center[1]-a.center[1]
  if(Math.abs(dx)>a.span[0]+b.span[0]+2*gap||Math.abs(dz)>a.span[1]+b.span[1]+2*gap)return false
  const [w,d]=a.half
  if(b.round){
    const [x,z]=rotate([dx,dz],-a.yaw)
    return Math.hypot(Math.max(0,Math.abs(x)-w),Math.max(0,Math.abs(z)-d))<b.half[0]+gap-eps
  }
  // Split the clearance across both rotated boxes. The decision must be
  // independent of the order of the automatic and sweep-line tests.
  const r=(gap-eps)/2
  return crosses({...a,half:[w+r,d+r]},{...b,half:[b.half[0]+r,b.half[1]+r]})
}

function overhead(a:Volume,planes:Top[]){
  return planes.some(t=>t.y>a.low+contact+eps&&t.y<a.high+margin-eps&&
    crosses(a,{center:[t.x,t.z],half:[t.w,t.d],yaw:0,entry:0}))
}

function local(parent:Node,n:Node,library:Library){
  return relative(parent,box({...n,...restPose(parent,n,library)},library))
}

function checked(parent:Node,child:Node,library:Library,planes:Top[]){
  if(child.rest!==parent.id||child.snap!=='absolute'||child.anchor||child.id===parent.id)
    throw Error('「'+child.name+'」没有正确连接到「'+parent.name+'」的台面。')
  const a=local(parent,child,library),[x,z]=a.center,[w,d]=a.span
  const levels=planes.filter(t=>Math.abs(a.low-t.y)<=contact+eps)
  if(!levels.length)throw Error('「'+child.name+'」底部没有贴合「'+parent.name+'」的台面，请重新放置。')
  if(!levels.some(t=>Math.abs(x-t.x)+w+margin<=t.w+eps&&Math.abs(z-t.z)+d+margin<=t.d+eps))
    throw Error('「'+child.name+'」太靠近台面边缘或已经越界，请往里移或缩小物品。')
  if(overhead(a,planes))throw Error('「'+child.name+'」上方净空不足，请换一层或降低物品高度。')
  return a
}

function checkPair(child:Node,a:Volume,n:Node,b:Volume){
  if(clash(a,b,margin))throw Error('「'+child.name+'」与「'+n.name+'」间距不足，请将它们分开。')
}

/** Check a stored local pose, including its lowest measured point. Pass other
 * local siblings to check spacing as well. No changes are made on failure. */
export function checkRest(parent:Node,child:Node,library:Library,siblings:readonly Node[]=[]):void{
  const a=checked(parent,child,library,table(parent,library).planes)
  if(child.visible)for(const n of siblings){
    if(n.id===child.id||n.rest!==parent.id||!n.visible)continue
    checkPair(child,a,n,local(parent,n,library))
  }
}

/** Batch validator for loading or editing a whole support. Compute each
 * oriented box once and sweep the less congested axis before exact SAT. */
export function checkGroup(parent:Node,children:readonly Node[],library:Library):void{
  if(!children.length)return
  const {planes}=table(parent,library)
  const list:{node:Node,box:Volume}[]=[]
  for(const node of children){
    const box=checked(parent,node,library,planes)
    if(node.visible)list.push({node,box})
  }
  if(list.length<2)return
  const pressure=(k:0|1)=>{
    let lo=Infinity,hi=-Infinity,total=0
    for(const {box:b} of list){
      lo=Math.min(lo,b.center[k]-b.span[k])
      hi=Math.max(hi,b.center[k]+b.span[k])
      total+=b.span[k]+margin
    }
    return total/Math.max(hi-lo,margin)
  }
  const k=pressure(0)<=pressure(1)?0:1
  const start=(b:Volume)=>b.center[k]-b.span[k]
  list.sort((a,b)=>start(a.box)-start(b.box))
  const active:typeof list=[]
  for(const row of list){
    const lo=start(row.box)-2*margin
    for(let j=active.length-1;j>=0;j--){
      const {node,box:b}=active[j]
      if(b.center[k]+b.span[k]<lo){
        active[j]=active[active.length-1]
        active.pop()
      }else checkPair(row.node,row.box,node,b)
    }
    active.push(row)
  }
}

type Range=[number,number]
type Piece={node:Node,shape:Volume,index:number}
type Table=ReturnType<typeof table>

// Radius of the extra half-clearance projected on either parent axis.
const padding=(v:Volume,gap:number)=>v.round?gap/2:(Math.abs(Math.cos(v.yaw*deg))+Math.abs(Math.sin(v.yaw*deg)))*gap/2

// Explicit directions are hard constraints relative to the parent, not
// the camera or the centre of each individual patch on a divided desk.
function limits(t:Top,shape:Volume,table:Table,side:Side,gap:number){
  const w=t.w-shape.span[0]-gap,d=t.d-shape.span[1]-gap
  const x:Range=[t.x-w,t.x+w],z:Range=[t.z-d,t.z+d]
  const {rx,rz}=table
  if(side==='left')x[1]=Math.min(x[1],-.1*rx)
  if(side==='right')x[0]=Math.max(x[0],.1*rx)
  if(side==='back')z[1]=Math.min(z[1],-.1*rz)
  if(side==='front')z[0]=Math.max(z[0],.1*rz)
  if(side==='center'){
    x[0]=Math.max(x[0],-.45*rx);x[1]=Math.min(x[1],.45*rx)
    z[0]=Math.max(z[0],-.45*rz);z[1]=Math.min(z[1],.45*rz)
  }
  if(x[0]<=x[1]+eps&&z[0]<=z[1]+eps)return {x,z}
}

/** Add exact obstacle tangencies as well as regular probes. A slender book
 * can occupy the last slot in a row even if the grid misses the gap. */
function samples(axis:0|1,[lo,hi]:Range,focus:number,shape:Volume,others:Volume[],gap:number){
  const points=new Set([clamp(focus,lo,hi),lo,hi])
  for(let i=1;i<8;i++)points.add(lo+(hi-lo)*i/8)
  const reach=shape.span[axis]+padding(shape,gap)
  for(const b of others){
    const delta=b.span[axis]+padding(b,gap)+reach
    for(const p of [b.center[axis]-delta,b.center[axis]+delta])if(p>lo&&p<hi)points.add(p)
  }
  return [...points].sort((a,b)=>Math.abs(a-focus)-Math.abs(b-focus))
}

function aim(piece:Piece,n:number,{rx,rz}:Table,side:Side,shortest:number,tallest:number):XZ{
  const f=(piece.index+.5)/n-.5
  const x=side==='left'?-.56:side==='right'?.56:0
  const z=side==='front'?.56:side==='back'?-.56:0
  // Stagger a row in depth, keeping tall items towards the back.
  const wide=rx>=rz
  const stagger=n>1?(piece.index%2 ? .22 : -.22):0
  const bias=(shortest+tallest-2*(piece.shape.high-piece.shape.low))/tallest
  const across=wide?f:stagger
  const along=(wide?stagger:f)*(1-Math.abs(bias))+.36*bias
  const spanX=x!==0||side==='center' ? .56 : 1.28
  const spanZ=z!==0||side==='center' ? .56 : 1.28
  return [(x+across*spanX)*rx,(z+along*spanZ)*rz]
}

type Slot={ranges:Range[],radius:number,goal:number}

/** The rightmost feasible suffix supplies a bound for every item. Moving
 * a predecessor left never hurts its successors, even across disjoint tops. */
function fillRow(slots:Slot[]){
  const right:number[]=[],xs:number[]=[]
  let edge=Infinity
  for(let i=slots.length-1;i>=0;i--){
    const {ranges,radius}=slots[i]
    const limit=edge-radius
    let max=-Infinity
    for(const [a,b] of ranges)if(a<=limit+eps)max=Math.max(max,Math.min(b,limit))
    if(!Number.isFinite(max))return
    right[i]=max
    edge=max-radius
  }
  edge=-Infinity
  for(const [i,{ranges,radius,goal}] of slots.entries()){
    let best=Infinity
    for(const [a,b] of ranges){
      const lo=Math.max(a,edge+radius),hi=Math.min(b,right[i])
      if(lo>hi+eps)continue
      const x=clamp(goal,lo,hi)
      if(Math.abs(x-goal)<Math.abs(best-goal))best=x
    }
    if(!Number.isFinite(best))return
    xs.push(best)
    edge=best+radius
  }
  return xs
}

function freeIntervals(ranges:Range[],cuts:Range[]){
  const free:Range[]=[]
  cuts.sort((a,b)=>a[0]-b[0])
  for(const [a,b] of ranges){
    let cursor=a
    for(const [left,right] of cuts){
      if(cursor>b+eps||left>=b-eps)break
      if(right<=cursor+eps)continue
      if(left>=cursor-eps)free.push([cursor,Math.max(cursor,left)])
      cursor=right
    }
    if(cursor<=b+eps)free.push([Math.min(cursor,b),b])
  }
  return free
}

/** A row never falls back to staggered placement. For each common height,
 * sweep possible depths at the boundaries of support and exclusion rectangles.
 * Projected spans deliberately keep adjacent silhouettes separate along X. */
function row(parent:Node,pieces:Piece[],groups:Top[][],space:Table,nearby:Volume[]):Node[]{
  const {scale,planes}=space,n=pieces.length
  let budget=120000
  for(const gap of [.018,margin])for(const group of groups){
    const y=group[0].y,left=Math.min(...group.map(t=>t.x-t.w)),right=Math.max(...group.map(t=>t.x+t.w))
    const front=Math.max(...group.map(t=>t.z+t.d)),back=Math.min(...group.map(t=>t.z-t.d))
    const center=(front+back)/2,depths=new Set([center])
    if(pieces.reduce((sum,p)=>sum+2*p.shape.span[0]+gap,gap)>right-left+eps)continue
    let checks=n
    const columns=pieces.map(({shape,index})=>{
      const radius=shape.span[0]+padding(shape,gap),depth=shape.span[1]+padding(shape,gap)
      const goal=left+(right-left)*(index+.5)/n,high=y+shape.high-shape.low
      const supports=group.flatMap(t=>limits(t,shape,space,'row',gap)??[])
      for(const s of supports)for(const z of s.z)depths.add(z)
      const blocks:Top[]=[]
      for(const b of nearby)if(b.high+gap>y&&b.low<high+gap){
        const pad=padding(b,gap)
        blocks.push({x:b.center[0],z:b.center[1],y,w:b.span[0]+pad,d:b.span[1]+pad})
      }
      for(const t of planes)if(t.y>y+contact+eps&&t.y<high+margin-eps)blocks.push(t)
      checks+=blocks.length
      for(const t of blocks)for(const z of [t.z-t.d-depth,t.z+t.d+depth])if(z>=back&&z<=front)depths.add(z)
      return (z:number):Slot=>{
        const ranges=supports.filter(s=>z>=s.z[0]-eps&&z<=s.z[1]+eps).map(s=>s.x)
        const cuts=blocks.filter(t=>Math.abs(t.z-z)<t.d+depth-eps)
          .map((t):Range=>[t.x-t.w-radius,t.x+t.w+radius])
        return {goal,radius,ranges:freeIntervals(ranges,cuts)}
      }
    })
    let best:XZ[]|undefined,cost=Infinity
    for(const z of [...depths].sort((a,b)=>Math.abs(a-center)-Math.abs(b-center))){
      const offset=n*(z-center)**2
      if(offset>=cost)break
      if((budget-=checks)<0)throw Error('台面候选位置过多，请减少一排中的物件数量或移开遮挡。')
      const slots=columns.map(at=>at(z)),forward=fillRow(slots)
      if(!forward)continue
      // Balance wide neighbours with the mirrored solution, but never
      // average a placement into the gap between two support rectangles.
      const reverse=fillRow(slots.slice().reverse().map(s=>({goal:-s.goal,radius:s.radius,
        ranges:s.ranges.map(([a,b]):Range=>[-b,-a])})))?.reverse().map(v=>-v)
      const trials=[forward]
      if(reverse){
        const mean=forward.map((x,i)=>(x+reverse[i])/2)
        if(mean.every((x,i)=>slots[i].ranges.some(([a,b])=>x>=a-eps&&x<=b+eps)))trials.push(mean)
        trials.push(reverse)
      }
      for(const xs of trials){
        const score=xs.reduce((sum,x,i)=>sum+(x-slots[i].goal)**2,offset)
        if(score<cost){cost=score;best=xs.map(x=>[x,z])}
      }
    }
    if(best)return pieces.map(({node,shape,index}):Node=>({...node,rest:parent.id,snap:'absolute',
      position:[best![index][0]/scale[0],(y-shape.low)/scale[1],best![index][1]/scale[2]]}))
  }
  throw Error('「'+parent.name+'」没有足够空间按顺序摆成一排，请移开遮挡、缩小物品或换更宽的台面。')
}

/** Candidates that fit by measured footprint alone. Actual placement adds
 * occupancy and height checks. UI and model get the same size constraints. */
export function surfaceChoices(parent:Node,library:Library){
  const surfaces=supportSurfaces(parent,library)
  if(!surfaces.length||parent.rotation[0]||parent.rotation[2])return []
  const {planes}=table(parent,library)
  return [...library.values()].flatMap(item=>(item.bounds??[]).flatMap((b,variant)=>
    planes.some(t=>2*t.w>=b.width*item.height+2*margin&&2*t.d>=b.depth*item.height+2*margin)
      ?[{item,variant}]:[])).sort((a,b)=>a.item.height-b.item.height)
}

export function onSurface(parent:Node,library:Library){
  return surfaceChoices(parent,library).filter(v=>v.variant===0).map(v=>v.item)
}

/** One transaction must fit on a common plane. Relax preferred spacing before
 * trying a dense layout from the far corner. Never relax the minimum margin. */
export function arrange(site:Compiled,parentId:string,children:Node[],side:Side='any'):Node[]{
  const parent=site.byId.get(parentId),library=site.library
  if(!parent?.visible||parent.sample!==undefined||!site.world.nodes.some(n=>n.id===parentId&&n.visible))
    throw Error('请先确认并选中一个可见的独立模型作为台面。')
  const space=table(parent,library),{planes,scale,rx,rz}=space
  if(!children.length)return []
  const ids=new Set([parentId])
  const pieces:Piece[]=children.map((node,index)=>{
    if(ids.has(node.id)||node.anchor)throw Error('「'+node.name+'」编号重复、与台面相同或仍在沿路摆放。')
    ids.add(node.id)
    return {node,index,shape:volume(box({...node,position:[0,0,0]},library))}
  })
  for(const p of pieces)if(!planes.some(t=>limits(t,p.shape,space,side,margin)))
    throw Error('「'+p.node.name+'」在指定区域内放不稳，请缩小物品、转向或换更宽的台面。')
  const nearby:Volume[]=[]
  const reserve=(ob:Obstacle)=>{
    if(ids.has(ob.id))return
    const b=relative(parent,ob)
    if(Math.abs(b.center[0])<=rx+b.span[0]+.05&&Math.abs(b.center[1])<=rz+b.span[1]+.05)nearby.push(b)
  }
  for(const b of site.obstacles)if(site.byId.get(b.id)?.body.kind!=='prop')reserve(b)
  for(const n of site.objects)if(n.body.kind==='prop'&&!ids.has(n.id))reserve(box(n,library,false))
  const levels=new Map<number,Top[]>()
  for(const t of planes){
    const row=levels.get(t.y)??[]
    row.push(t)
    levels.set(t.y,row)
  }
  const area=(ts:Top[])=>ts.reduce((sum,t)=>sum+t.w*t.d,0)
  const groups=[...levels.values()].sort((a,b)=>area(b)-area(a)||b[0].y-a[0].y)
  if(side==='row')return row(parent,pieces,groups,space,nearby)
  pieces.sort((a,b)=>b.shape.span[0]*b.shape.span[1]-a.shape.span[0]*a.shape.span[1])
  const heights=pieces.map(p=>p.shape.high-p.shape.low)
  const shortest=Math.min(...heights),tallest=Math.max(...heights)
  let budget=120000
  for(const mode of ['spaced','close','columns','rows'])for(const group of groups){
    const gap=mode==='spaced' ? .018 : margin,y=group[0].y
    // Large-first by one projected dimension leaves a continuous strip on
    // the other axis, unlike a radial score which can strand narrow gaps.
    const k=mode==='columns'?0:mode==='rows'?1:undefined
    if(k!==undefined)pieces.sort((a,b)=>b.shape.span[k]-a.shape.span[k])
    const occupied=nearby.slice(),result:Node[]=[]
    for(const piece of pieces){
      const {shape,node,index}=piece
      const high=y+shape.high-shape.low
      const others=occupied.filter(b=>b.high+gap>y&&b.low<high+gap)
      const [ax,az]=k!==undefined?[-rx,-rz]:aim(piece,pieces.length,space,side,shortest,tallest)
      let best:Volume|undefined,cost=Infinity
      for(const t of group){
        const range=limits(t,shape,space,side,gap)
        if(!range)continue
        const xs=samples(0,range.x,ax,shape,others,gap),zs=samples(1,range.z,az,shape,others,gap)
        for(const u of k===1?zs:xs){
          const outer=(u-(k===1?az:ax))**2
          if(outer>=cost)break
          for(const v of k===1?xs:zs){
            const score=k===undefined?outer+(v-az)**2:outer
            if(score>=cost)break
            if(--budget<0)throw Error('台面候选位置过多，请分批摆放或减少物品。')
            const trial:Volume={...shape,center:k===1?[v,u]:[u,v],low:y,high}
            if(overhead(trial,planes)||others.some(b=>clash(trial,b,gap)))continue
            cost=score;best=trial
            break
          }
        }
      }
      if(!best)break
      const position:XYZ=[best.center[0]/scale[0],(y-shape.low)/scale[1],best.center[1]/scale[2]]
      result[index]={...node,rest:parentId,snap:'absolute',position}
      occupied.push(best)
    }
    if(occupied.length===nearby.length+pieces.length)return result
  }
  throw Error('「'+parent.name+'」同一台面的空间或上方净空不足，请移开其他物品、缩小尺寸或分批摆放。')
}
