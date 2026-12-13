import {DoubleSide, Matrix4, Mesh, Ray, Vector3, type Object3D, type Triangle} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {walker, type Compiled, type XYZ} from '../../sdk/index.js'
import {disposeGeometry, Palette, TextureBank} from '../../renderer/kit.js'
import {terrain} from '../../renderer/landscape.js'
import {ribbon} from '../../renderer/routes.js'

// As in tests/grade-mesh.mjs, skip only the texture read in Node. The renderer
// computes every position, index and material group. No WebGL context is made.
function tile(site:Compiled,pal:Palette){
  if(typeof document!=='undefined')return terrain(site,pal).mesh
  const old=Object.getOwnPropertyDescriptor(globalThis,'document')
  const ctx={translate(){},scale(){},fillRect(){},getImageData:()=>({data:new Uint8ClampedArray()})}
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({getContext:()=>ctx})}})
  try{return terrain(site,pal).mesh}
  finally{if(old)Object.defineProperty(globalThis,'document',old);else Reflect.deleteProperty(globalThis,'document')}
}

// Height range of the part of a triangle in an upright circular footprint.
// A linear function attains its extrema at an edge endpoint (including circle
// intersections) or along the gradient on a circular arc. Vertical triangles
// have no interior extrema, so this also catches the sides of bridge piers.
function overhead(t:Triangle,[x,y,z]:XYZ,r:number,step:number){
  const {a,b,c}=t
  if(Math.max(a.y,b.y,c.y)<=y+step)return Infinity
  let lo=Infinity,hi=-Infinity
  function include(h:number){lo=Math.min(lo,h);hi=Math.max(hi,h)}
  function edge(p:Vector3,q:Vector3){
    const px=p.x-x,pz=p.z-z,dx=q.x-p.x,dz=q.z-p.z
    const d=dx*dx+dz*dz,k=px*dx+pz*dz,l=px*px+pz*pz-r*r
    if(l<=0)include(p.y)
    const disc=k*k-d*l
    if(!d||disc<0)return
    const s=Math.sqrt(disc)
    for(const u of [(-k-s)/d,(-k+s)/d])if(u>0&&u<1)include(p.y+u*(q.y-p.y))
  }
  edge(a,b);edge(b,c);edge(c,a)
  const u=b.x-a.x,v=b.z-a.z,m=c.x-a.x,n=c.z-a.z,det=u*n-v*m
  if(det){
    const gx=((b.y-a.y)*n-(c.y-a.y)*v)/det,gz=(u*(c.y-a.y)-m*(b.y-a.y))/det
    const length=Math.hypot(gx,gz)
    for(const scale of length?[-r/length,r/length]:[0]){
      const dx=x+gx*scale-a.x,dz=z+gz*scale-a.z
      const i=(dx*n-dz*m)/det,j=(u*dz-v*dx)/det
      if(i>=0&&j>=0&&i+j<=1)include(a.y+dx*gx+dz*gz)
    }
  }
  return hi>y+step?Math.max(step,lo-y):Infinity
}

type Location={index:number,at:XYZ,stationM:number}
type Offset=Location&{floorM:number,deltaM:number}
type Ceiling=Location&{headroomM:number,blocker:string,part:string}
type Options={
  radius?:number,height?:number,step?:number,tolerance?:number,
  source?:'renderer'|'structure',details?:boolean
}

/** Audit a single road's supplied XYZ foot samples in metres. A second layer
 * above the allowed step is overhead, never the supporting floor. Only static
 * terrain and paths are included. This does not simulate host physics or sweep
 * between samples. Positive delta means the foot floats above the mesh. */
export async function auditMesh(site:Compiled,points:XYZ[],roadId:string,options:Options={}){
  const {radius=walker.radius,height=walker.height,step=walker.step,tolerance=.03}=options
  if(![radius,height,step,tolerance].every(Number.isFinite)||radius<=0||height<=0||step<0||tolerance<0)
    throw Error('步行半径、净高、步高或测量误差无效。')
  const road=site.ground.decks.find(r=>r.node.id===roadId)
  if(!road||!points.length||!points.every(p=>p.length===3&&p.every(Number.isFinite)))
    throw Error('需要一条可见路线及其有效三维足点。')
  const source=options.source??'renderer'
  const drawBridge=source==='structure'?(await import('../../app/landform/bridge-render.js')).bridgeRibbon:ribbon
  const bank=new TextureBank(),pal=new Palette(site.world,bank),roots:Object3D[]=[]
  const triangles={terrain:0,paths:0}
  const paths:{id:string,part:string,main:boolean,support:boolean,closed:boolean,bvh:MeshBVH}[]=[]
  try{
    const land=tile(site,pal)
    roots.push(land)
    const soil=new MeshBVH(land.geometry,{indirect:true})
    triangles.terrain=land.geometry.index!.count/3
    const identity=new Matrix4()
    for(const r of site.ground.roads.values()){
      if(!r.node.visible||r.route.use==='river')continue
      const root=(r.route.use==='bridge'?drawBridge:ribbon)(site.ground,r,pal)
      roots.push(root)
      root.updateMatrixWorld(true)
      root.traverse(mesh=>{
        if(!(mesh instanceof Mesh))return
        if(!mesh.matrixWorld.equals(identity))throw Error('路径网格已改用局部坐标，请同步测量变换。')
        const bvh=new MeshBVH(mesh.geometry,{indirect:true})
        triangles.paths+=mesh.geometry.index.count/3
        const main=mesh===root.children[0]
        paths.push({bvh,id:r.node.id,part:mesh.userData.bridgeRole??mesh.name,main,support:site.ground.decks.includes(r),
          closed:!main&&r.route.use==='bridge'})
      })
    }
    const ray=new Ray(new Vector3(),new Vector3(0,-1,0))
    const top=land.geometry.boundingBox!.max.y+1
    const floating:Offset[]=[],sunken:Offset[]=[],blocked:Ceiling[]=[]
    const missingDeck:Location[]=[],boundarySnaps:Location[]=[]
    const details: (Offset&{headroomM:number|null,part?:string,blocker?:string})[]|undefined=options.details?[]:undefined
    let worst:Offset|null=null,lowest:Ceiling|null=null
    let stationM=0,maxFloatM=0,maxSinkM=0,maxTerrainErrorM=0
    for(const [index,at] of points.entries()){
      const [x,y,z]=at
      if(index){
        const prev=points[index-1]
        stationM+=Math.hypot(x-prev[0],y-prev[1],z-prev[2])
      }
      const loc={index,at,stationM}
      ray.origin.set(x,top,z)
      const bed=soil.raycastFirst(ray,DoubleSide)?.point.y
      if(bed===undefined)throw Error('未命中地形网格，足点 '+index)
      maxTerrainErrorM=Math.max(maxTerrainErrorM,Math.abs(bed-site.ground.height([x,z])))
      let floorM=bed,hitDeck=false
      let ceiling:Ceiling|null=null
      ray.origin.y=y+step
      for(const {id,part,bvh,main,support,closed} of paths){
        if(support){
          let hit=bvh.raycastFirst(ray,DoubleSide)?.point.y
          if(id===roadId&&main){
            // Float32 cut ends can round inward. Count the mismatch even
            // when the nearest triangle is within two units of precision.
            const precision=2**-22*Math.max(1,Math.abs(x),Math.abs(y),Math.abs(z))
            if(hit===undefined&&[road.curve.points[0],road.curve.points.at(-1)!]
              .some(p=>Math.hypot(x-p[0],z-p[1])<=precision)){
              const near=bvh.closestPointToPoint(new Vector3(...at),undefined,0,precision)
              if(near){hit=near.point.y;boundarySnaps.push(loc)}
            }
            hitDeck=hit!==undefined
          }
          if(hit!==undefined)floorM=Math.max(floorM,hit)
        }
        let clearance=Infinity
        bvh.shapecast({
          intersectsBounds:({min,max})=>max.y>y+step&&min.y<y+clearance&&
            x+radius>=min.x&&x-radius<=max.x&&z+radius>=min.z&&z-radius<=max.z,
          intersectsTriangle:t=>{
            clearance=Math.min(clearance,overhead(t,at,radius,step))
            return clearance===step
          },
        })
        // An upright body completely enclosed by a large pier can miss all
        // its side triangles. The bridge detail bins consist of closed prisms.
        // Count distinct cap crossings (a fan can report several co-located hits).
        if(closed&&clearance>step&&bvh.geometry.boundingBox!.containsPoint(ray.origin)){
          const caps=bvh.raycast(ray,DoubleSide).map(h=>h.distance).sort((a,b)=>a-b)
          if(caps.filter((d,i)=>!i||d-caps[i-1]>1e-7).length%2)clearance=step
        }
        if(clearance<(ceiling?.headroomM??Infinity))ceiling={...loc,headroomM:clearance,blocker:id,part}
      }
      if(!hitDeck)missingDeck.push(loc)
      if(ceiling){
        if(!lowest||ceiling.headroomM<lowest.headroomM)lowest=ceiling
        if(ceiling.headroomM<height)blocked.push(ceiling)
      }
      const deltaM=y-floorM,offset={...loc,floorM,deltaM}
      details?.push({...offset,headroomM:ceiling?.headroomM??null,part:ceiling?.part,blocker:ceiling?.blocker})
      if(!worst||Math.abs(deltaM)>Math.abs(worst.deltaM))worst=offset
      maxFloatM=Math.max(maxFloatM,deltaM)
      maxSinkM=Math.max(maxSinkM,-deltaM)
      if(deltaM>tolerance)floating.push(offset)
      if(deltaM< -tolerance)sunken.push(offset)
    }
    return {roadId,source,details,samples:points.length,triangles,radiusM:radius,heightM:height,stepM:step,
      toleranceM:tolerance,maxFloatM,maxSinkM,maxAbsM:Math.max(maxFloatM,maxSinkM),maxTerrainErrorM,
      minHeadroomM:lowest?.headroomM??null,floating,sunken,blocked,missingDeck,boundarySnaps,worst,lowest}
  }finally{
    for(const root of roots)disposeGeometry(root)
    pal.dispose()
    bank.dispose()
  }
}
