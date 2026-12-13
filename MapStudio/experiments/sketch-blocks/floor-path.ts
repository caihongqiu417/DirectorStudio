import {bounds,dist,edgeDistance,horizontal,inside,mid,overlaps,rotate,v3,walk,walker,
  type Compiled,type XYZ,type XZ} from '../../sdk/index.js'

const eps=1e-7,limit=.08
const {radius,height}=walker
const near=(p:XZ,r:XZ[],margin:number)=>margin?inside(p,r)||edgeDistance(p,r)<margin:inside(p,r)&&edgeDistance(p,r)>eps
type Obstruction=(p:XZ)=>boolean

// Split at every crossing of a reserved shaft. A line that grazes a
// corner may spend less than a walk substep inside the opening.
function enters(p:XZ,q:XZ,ring:XZ[],exclude:boolean){
  const dx=q[0]-p[0],dz=q[1]-p[1],ts=[0,1]
  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length]
    const x=b[0]-a[0],z=b[1]-a[1],det=dx*z-dz*x
    if(Math.abs(det)<1e-12)continue
    const u=a[0]-p[0],v=a[1]-p[1],t=(u*z-v*x)/det,s=(u*dz-v*dx)/det
    if(t>0&&t<1&&s>=-eps&&s<=1+eps)ts.push(t)
  }
  if(ts.length===2&&dist(p,q)>.057)return false
  ts.sort((a,b)=>a-b)
  for(let i=1;i<ts.length;i++)if(ts[i]-ts[i-1]>eps){
    const m=mid(p,q,(ts[i-1]+ts[i])/2)
    if(inside(m,ring)===exclude&&edgeDistance(m,ring)>eps)return true
  }
  return false
}

/** Preselect the vertical sections relevant to this floor, then look only
 * in the bucket containing the query. Graph nodes never call walkSpace. */
function plan(site:Compiled,y:number,outline:XZ[],blocks:XZ[][]){
  const bins=new Map<number,Obstruction[]>(),size=2,box=bounds(outline)
  const col=(x:number)=>Math.floor(x/size)
  const key=(x:number,z:number)=>x*1000000+z
  function add(l:number,t:number,r:number,b:number,test:Obstruction){
    const maxX=col(Math.min(r,box.left+box.width)),maxZ=col(Math.min(b,box.top+box.depth))
    for(let x=col(Math.max(l,box.left));x<=maxX;x++)for(let z=col(Math.max(t,box.top));z<=maxZ;z++){
      const k=key(x,z),list=bins.get(k)
      if(list)list.push(test)
      else bins.set(k,[test])
    }
  }
  function region(poly:XZ[],margin:number){
    const {left,top,width,depth}=bounds(poly)
    const l=left-margin,r=left+width+margin,t=top-margin,b=top+depth+margin
    add(l,t,r,b,([x,z])=>x>=l&&x<=r&&z>=t&&z<=b&&near([x,z],poly,margin))
  }
  for(const s of site.sections??[]){
    const wall=s.side
    if(wall){
      if(wall.high>y+eps&&wall.low<y+height-eps)region(wall.outline,radius+.002)
      continue
    }
    // A tread, slab or low overhead with a horizontal top can intrude
    // into standing space despite having no upright side collider.
    const n=site.byId.get(s.id),body=n?.body
    if(!n||n.rotation[2]||body?.kind!=='shape'||n.position[1]>=y+height-eps||
      n.position[1]+body.height*n.scale[1]<=y+limit)continue
    const w=body.width/2,d=body.depth/2
    const area:XZ[]=body.area??[[-w,-d],[w,-d],[w,d],[-w,d]]
    region(area.map(([x,z])=>{
      const [u,v]=rotate([x*n.scale[0],z*n.scale[2]],n.rotation[1])
      return [u+n.position[0],v+n.position[2]]
    }),.006)
  }
  for(const o of site.obstacles){
    if(o.high<=y+.28||o.low>=y+height)continue
    const r=Math.hypot(o.half[0]+radius,o.half[1]+radius),[x,z]=o.center
    add(x-r,z-r,x+r,z+r,p=>overlaps(o,p,radius+.002))
  }
  for(const block of blocks)if(block.length>=3)region(block,0)
  const ban=([x,z]:XZ,r:number)=>add(x-r,z-r,x+r,z+r,p=>Math.hypot(x-p[0],z-p[1])<r)
  const valid=(p:XZ)=>(inside(p,outline)||edgeDistance(p,outline)<eps)&&
    !bins.get(key(col(p[0]),col(p[1])))?.some(test=>test(p))
  return {valid,ban}
}

class Heap{
  entries:{id:number,f:number}[]=[]
  push(id:number,f:number){
    const q=this.entries
    let i=q.length
    while(i>0){
      const j=(i-1)>>1
      if(q[j].f<=f)break
      q[i]=q[j];i=j
    }
    q[i]={id,f}
  }
  take(){
    const q=this.entries,first=q[0],last=q.pop()!
    if(q.length){
      let i=0
      for(;;){
        let k=2*i+1
        if(k>=q.length)break
        if(k+1<q.length&&q[k+1].f<q[k].f)k++
        if(q[k].f>=last.f)break
        q[i]=q[k];i=k
      }
      q[i]=last
    }
    return first.id
  }
}

function search(a:XZ,b:XZ,outline:XZ[],step:number,valid:Obstruction,clear:(p:XZ,q:XZ)=>boolean){
  const {left,top,width,depth}=bounds(outline)
  step=Math.max(step,Math.sqrt(width*depth/280000))
  const w=Math.ceil(width/step)+1,h=Math.ceil(depth/step)+1,n=w*h
  if(n>480000)return
  const x0=a[0]-Math.floor((a[0]-left)/step)*step,z0=a[1]-Math.floor((a[1]-top)/step)*step
  const start=Math.round((a[1]-z0)/step)*w+Math.round((a[0]-x0)/step)
  const point=(i:number):XZ=>[x0+(i%w)*step,z0+Math.floor(i/w)*step]
  const cost=new Float64Array(n).fill(Infinity),parent=new Int32Array(n).fill(-1)
  const done=new Uint8Array(n),queue=new Heap()
  cost[start]=0;queue.push(start,dist(a,b))
  while(queue.entries.length){
    const id=queue.take()
    if(done[id])continue
    done[id]=1
    const p=point(id)
    if(dist(p,b)<=step*1.6&&clear(p,b)){
      const path=[b]
      for(let k=id;k!==start;k=parent[k])path.push(point(k))
      path.push(a)
      // String-pull on the conservative 2D diagram before replaying
      // candidate segments with the full SDK in both directions.
      const line=[a]
      for(let k=path.length-1;k>0;){
        let next=0
        while(next<k-1&&!clear(path[k],path[next]))next++
        line.push(path[next]);k=next
      }
      return line
    }
    for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
      const x=id%w+dx,j=id+dx+dz*w
      if(x<0||x>=w||j<0||j>=n||done[j])continue
      const d=cost[id]+step*(dx&&dz?Math.SQRT2:1)
      if(d>=cost[j]-eps)continue
      const q=point(j)
      if(!valid(q)){done[j]=1;continue}
      if(!clear(p,q))continue
      cost[j]=d;parent[j]=id;queue.push(j,d+dist(q,b))
    }
  }
}

/** World metres. Includes both endpoints. Only the final polylines are
 * replayed with actual collision and floor sampling. A stair is entered
 * by its own route, never by a connector crossing its plan footprint. */
export function floorPath(site:Compiled,from:XYZ,to:XYZ,outline:XZ[],blocks:XZ[][]=[]):XYZ[]|undefined{
  const a=horizontal(from),b=horizontal(to),y=from[1]
  if(outline.length<3||!from.concat(to).every(Number.isFinite)||Math.abs(to[1]-y)>limit+eps)return
  const {valid,ban}=plan(site,y,outline,blocks)
  // A landing may sit exactly on the boundary of an excluded flight.
  for(const v of [a,b]){
    if(!valid(v))return
    const space=site.ground.walkSpace(v,y,limit)
    if(Math.abs(space.floor-y)>limit+eps||space.ceiling-space.floor<height||space.support<radius)return
  }
  const clear=(p:XZ,q:XZ)=>{
    if(enters(p,q,outline,false)||blocks.some(r=>r.length>=3&&enters(p,q,r,true)))return false
    const n=Math.ceil(dist(p,q)/.057)
    for(let i=1;i<n;i++)if(!valid(mid(p,q,i/n)))return false
    return true
  }
  function replay(path:XZ[],start:XYZ){
    let feet=start
    const trail:XYZ[]=[start]
    for(let i=1;i<path.length;i++){
      const p=path[i-1],q=path[i],n=Math.max(1,Math.ceil(dist(p,q)/.17))
      for(let j=1;j<=n;j++){
        const target=mid(p,q,j/n)
        const pos=walk(site,feet,target[0]-feet[0],target[1]-feet[2],radius,limit,{drop:limit})
        if(dist(horizontal(pos),target)>1e-5||Math.abs(pos[1]-y)>limit+eps){
          ban(target,Math.min(.24,dist(target,a)*.75,dist(target,b)*.75))
          return
        }
        feet=pos
      }
      trail.push(feet)
    }
    return trail
  }
  for(const stride of [0,.22,.14,.085]){
    const path=stride?search(a,b,outline,stride,valid,clear):clear(a,b)?[a,b]:undefined
    if(!path)continue
    const trace=replay(path,from)
    if(trace&&replay(path.slice().reverse(),to)){
      trace[trace.length-1]=to
      return trace
    }
  }
}
