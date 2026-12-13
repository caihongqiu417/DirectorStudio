import { clamp, Curve, dist, lerp, mid, type Compiled, type XZ } from '../index.js'
import { corridorCheck } from './corridor.js'
import type { Alignment, Rules } from './types.js'

type Frame=(along:number,across:number)=>XZ
type Window={lo:number,hi:number,side:number,start:number,r:number,pairs:number,cost:number}

/** Fill a clear rectangle with tangent straights and semicircles. Coordinates
 * are distances, not percentages of the original stroke. A pair of turns adds
 * two lanes and returns to the initial heading. Leave one road width between
 * the outermost arc and the start of an approach that changes lanes. */
function fold(w:Window,at:Frame,run:number,width:number){
  const {lo,hi,side,start,r,pairs}=w
  const points:XZ[]=[]
  const put=(x:number,z:number)=>points.push(at(x,z*side))
  // Bound circular and cubic chord error to 1% of pavement width.
  const tolerance=.01*width
  const divisions=Math.ceil(Math.PI/(2*Math.acos(1-tolerance/r)))
  function approach(d:number,z:number,exit:boolean){
    if(Math.abs(z)<1e-8)return
    // The second derivative of smoothstep has magnitude at most six.
    const n=Math.ceil(Math.sqrt(.75*Math.abs(z)/tolerance))
    for(let i=0;i<n;i++){
      const t=exit?1-i/n:(i+1)/n
      put(exit?run-t*d:t*d,z*t*t*(3-2*t))
    }
  }
  put(0,0)
  approach(lo-width,start,false)
  let z=start
  for(let turn=0;turn<pairs*2;turn++){
    const dir=turn%2?-1:1,center=dir>0?hi-r:lo+r
    for(let j=0;j<=divisions;j++){
      const angle=j*Math.PI/divisions
      put(center+dir*r*Math.sin(angle),z+r*(1-Math.cos(angle)))
    }
    z+=2*r
  }
  approach(run-hi-width,z,true)
  put(run,0)
  return points
}

/** Probe continuous clearance along each cross section. A clear point
 * across an exclusion does not imply the intervening lane can be used. */
function reach(center:XZ,end:XZ,clear:(a:XZ,b:XZ)=>boolean,width:number){
  if(!clear(center,center))return -Infinity
  const d=dist(center,end)
  if(clear(center,end))return d
  let lo=0,hi=d
  while(hi-lo>Math.max(.01,width*.005)){
    const m=(lo+hi)/2
    if(clear(center,mid(center,end,m/d)))lo=m
    else hi=m
  }
  return lo
}

/** Local geometric alternatives only. The navigation graph still supplies
 * the general detour. Evaluate the ink in one canonical uphill direction so
 * reversing a stroke never moves a turn to a different part of the hill. */
export function traverses(site:Compiled,c:Rules,stroke:Curve,area:XZ[],width:number):Alignment[]{
  const ground=site.ground
  let a=stroke.points[0],b=stroke.points.at(-1)!
  const run=dist(a,b)
  if(run<width||c.maxDeviationM===0)return []
  const rise=ground.height(b)-ground.height(a)
  const reverse=rise<0||rise===0&&(a[0]>b[0]||a[0]===b[0]&&a[1]>b[1])
  if(reverse)[a,b]=[b,a]
  const dx=(b[0]-a[0])/run,dz=(b[1]-a[1])/run
  const at:Frame=(x,z)=>[a[0]+dx*x-dz*z,a[1]+dz*x+dx*z]
  const height=ground.height(a),dy=Math.abs(rise)
  const grade=Math.max(.02,c.maxGrade),required=dy/grade
  const formed=corridorCheck(site,c,area,width,true)
  const natural=corridorCheck(site,c,area,width,false)
  if(!natural(a,a)||!natural(b,b))return []
  const canGrade=formed(a,a)&&formed(b,b)
  let left=0,right=0
  for(const [x,z] of area){
    const d=(z-a[1])*dx-(x-a[0])*dz
    left=Math.max(left,-d)
    right=Math.max(right,d)
  }
  // Bounded discovery grid. The complete final curve, including every
  // control edge, must pass a second continuous corridor test below.
  const n=clamp(Math.ceil(run/width),10,24)
  const rows=Array.from({length:n+1},(_,i)=>{
    const x=i*run/n,p=at(x,0)
    return {x,y:ground.height(p),
      left:canGrade?reach(p,at(x,-left),formed,width):0,
      right:canGrade?reach(p,at(x,right),formed,width):0}
  })
  let variation=0,weighted=0
  for(let i=1;i<=n;i++){
    const step=Math.abs(rows[i].y-rows[i-1].y)
    variation+=step
    weighted+=step*(rows[i].x+rows[i-1].x)/2
  }
  const steep=variation?weighted/variation:run/2
  const target=Math.max(run,required,variation/grade)
  const result:Alignment[]=[]
  function append(points:XZ[],curve:number,kind:Alignment['kind'],length:number){
    // Reserve vertical transition length at each pin where possible.
    const limit=Math.min(grade,Math.max(.02,dy/Math.max(run,length-2*width),variation/length))
    const ordered=reverse?points.slice().reverse():points
    result.push({points:ordered,curve,kind,...(kind==='follow'?{}:{limit})})
  }
  // Score straight-line station heights against a pinned ramp, and penalise
  // excess slope, length shortage and distance from the ink in metres. The
  // actual grade and cut/fill are measured later by the shared roadbed solver.
  function cost(path:Curve,wanted:number){
    const count=clamp(Math.ceil(path.length/width),12,48),pitch=path.length/count
    let previous=height,work=0,excess=0,ink=0
    for(let i=1;i<=count;i++){
      const t=i/count,p=path.at(t).point,y=ground.height(p)
      work+=Math.abs(y-lerp(height,height+dy,t))
      excess+=Math.max(0,Math.abs(y-previous)-grade*pitch)
      ink+=stroke.nearest(p).distance
      previous=y
    }
    return Math.abs(path.length-wanted)+Math.max(0,required-path.length)+
      (work/grade+ink)/count+excess/grade
  }
  function clear(points:XZ[],ok:typeof formed){
    for(let i=1;i<points.length;i++)if(!ok(points[i-1],points[i]))return false
    return true
  }

  for(const side of [-1,1]){
    const bends:{points:XZ[],path:Curve,cost:number}[]=[]
    const bound=side>0?right:left
    for(const row of rows.slice(1,-1)){
      // Invert the two-focus distance constraint at this station. Also
      // probe inside and beyond a blocked centre to find one-bank bends.
      const x=row.x,ellipse=Math.sqrt(Math.max(0,target*target-run*run)*
        Math.max(0,1-((2*x-run)/target)**2))/2
      const space=side>0?row.right:row.left
      const offsets=new Set([Math.max(width,ellipse),Math.max(width,space/2),space])
      if(space<=0)for(let k=1;k<=6;k++)offsets.add(bound*k/6)
      for(const d of offsets){
        if(d<width/2||d>bound)continue
        const q=at(x,side*d)
        if(!natural(a,q)||!natural(q,b))continue
        const points=[a,q,b],path=new Curve(points,1,.85)
        bends.push({points,path,cost:cost(path,target)})
      }
    }
    bends.sort((p,q)=>p.cost-q.cost)
    let found=false,graded=!canGrade
    for(const bend of bends.slice(0,8)){
      if(!found&&clear(bend.path.points,natural)){
        append(bend.points,1,'follow',bend.path.length)
        found=true
      }
      if(!graded&&clear(bend.path.points,formed)){
        append(bend.points,1,'grade',bend.path.length)
        graded=true
      }
      if(found&&graded)break
    }
    if(!canGrade||!variation)continue
    const windows:Window[]=[]
    for(let i=0;i<n;i++){
      const lo=rows[i].x
      let l=Infinity,h=Infinity
      for(let j=i;j<=n;j++){
        const row=rows[j],hi=row.x
        l=Math.min(l,side>0?row.left:row.right)
        h=Math.min(h,side>0?row.right:row.left)
        if(l<0||h<0)break
        // A full pair needs 4r laterally and 2r longitudinally plus a
        // straight between its turns. Bound the number of pairs to avoid an
        // unbounded search on very wide selections.
        for(let pairs=1;pairs<=3;pairs++){
          const r=Math.min(width,(hi-lo-width)/2,(l+h)/(4*pairs))
          if(r<width*.7)break // leave at least 0.2 widths inside the turn
          const sweep=4*pairs*r
          const capacity=(lead:number)=>Math.max(0,lead-width)**2/(6*r)
          const min=Math.max(-l,-capacity(lo)),max=Math.min(h,capacity(run-hi))-sweep
          if(min>max)continue
          const start=clamp(-sweep/2,min,max)
          const length=run+2*pairs*(hi-lo+(Math.PI-2)*r)
          const wanted=Math.max(target,required+2*width)
          const score=Math.abs(length-wanted)+Math.abs((lo+hi)/2-steep)+
            Math.max(0,required-length)+pairs*width
          windows.push({lo,hi,r,side,start,pairs,cost:score})
        }
      }
    }
    windows.sort((p,q)=>p.cost-q.cost)
    const choices:{points:XZ[],length:number,cost:number}[]=[]
    for(const w of windows.slice(0,16)){
      const points=fold(w,at,run,width)
      points[0]=a
      points[points.length-1]=b
      // The fold is piecewise linear. Its control segments are already
      // the exact swept geometry, independent of the arc table spacing.
      if(points.length>1024||!clear(points,formed))continue
      const path=new Curve(points,0,.85)
      choices.push({points,length:path.length,cost:cost(path,target)})
    }
    if(!choices.length)continue
    // Keep a low-work option and a longer one for tight grades. Only true
    // reversals, never the single bends above, receive the switchback label.
    const best=choices.sort((p,q)=>p.cost-q.cost)[0]
    const longest=choices.sort((p,q)=>q.length-p.length)[0]
    append(best.points,0,'switchback',best.length)
    if(longest.length-best.length>width)append(longest.points,0,'switchback',longest.length)
  }
  return result
}
