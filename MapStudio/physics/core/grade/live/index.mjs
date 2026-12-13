import {Vector3,Quaternion,Matrix4} from 'three'
import {walkingPreview} from '../preview.mjs'

const check=(ok,text)=>{if(!ok)throw Error(text)}
const get=(rows,id)=>rows.find(b=>b.id===id)
const point=(...xyz)=>new Vector3(...xyz)
const identity=[0,0,0,1]

// The floor is a single static compound shape. Fit a tangent plane to each
// cell's corners. Extend to the orthogonal bounding rectangle of its projected
// corners to cover seams without making a horizontal staircase.
export function fitBed({sample,body,bounds,floor,cell=.26,thickness=.08}){
  const [x0,z0,x1,z1]=bounds
  check(x1>x0&&z1>z0&&cell>0&&thickness>0,'需要有效地面边界和分块尺寸')
  const nx=Math.ceil((x1-x0)/cell),nz=Math.ceil((z1-z0)/cell)
  check(nx*nz<2000,'地面过大，请先裁剪走廊或选较大的分块')
  const dx=(x1-x0)/nx,dz=(z1-z0)/nz
  let lowest=Infinity,highest=-Infinity
  function height(x,z){
    const hit=sample([x,floor,z])
    check(hit.valid&&hit.body===body&&hit.normal[1]>.75,'超出缓坡范围或地面编号改变')
    lowest=Math.min(lowest,hit.point[1])
    highest=Math.max(highest,hit.point[1])
    return hit.point[1]
  }
  const nodes=Array.from({length:nz+1},(_,j)=>Array.from({length:nx+1},(_,i)=>height(x0+i*dx,z0+j*dz)))
  const shapes=[]
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
    const a=nodes[j][i],b=nodes[j][i+1],c=nodes[j+1][i],d=nodes[j+1][i+1]
    const x=x0+(i+.5)*dx,z=z0+(j+.5)*dz
    const gx=(b+d-a-c)/(2*dx),gz=(c+d-a-b)/(2*dz)
    const normal=point(-gx,1,-gz).normalize()
    const along=point(1,gx,0).normalize(),across=along.clone().cross(normal)
    const q=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(along,normal,across)).normalize()
    const extent=u=>Math.abs((u.x+gx*u.y)*dx)+Math.abs((u.z+gz*u.y)*dz)
    const y=(a+b+c+d+4*height(x,z))/8
    const center=point(x,y,z).addScaledVector(normal,-thickness/2)
    shapes.push({type:'box',size:[extent(along),thickness,extent(across)],offset:center.toArray(),
      rotation:q.toArray(),ground:true})
  }
  return {shapes,fit:{bounds,nx,nz,dx,dz,thickness,lowest,highest}}
}

// Original world rotations cannot be reused unchanged when a shin bends.
// Transfer the swing of each changed segment while retaining its twist.
function rotatedLegs(src,next){
  const rotations={...src.rotations}
  const direction=(j,a,b)=>point(...j[b]).sub(point(...j[a])).normalize()
  for(const s of ['Left','Right'])for(const [p,q] of [['Thigh','Shin'],['Shin','Foot'],['Foot','Toes']]){
    const a=s+p,b=s+q
    if(!rotations[a])continue
    const turn=new Quaternion().setFromUnitVectors(direction(src.joints,a,b),direction(next,a,b))
    rotations[a]=turn.multiply(new Quaternion(...rotations[a])).normalize().toArray()
  }
  return rotations
}

export function livePreview(source,id,{revision,sample,bedId,waterId,cell=.26}){
  check(source.frames.every(f=>f.actors?.length===1&&f.actors[0].id===id),'仅支持单人连续步行片段')
  check(!source.metadata?.grade&&Number.isFinite(source.systems?.actors?.floor),
    '换位需要从平底源镜头重新计算，不能叠加已拟合的动作')
  const {after}=walkingPreview(source,id,{revision,sample})
  const flatCollision=structuredClone(source)
  const actor=flatCollision.systems.actors
  check(!actor.obstacles?.length,'已有额外避让，需要先协调动作轨')
  const floor=actor.floor,track=actor.tracks[id]
  check(track.contacts.every(c=>c.kind==='foot'),'存在额外身体支撑，不能覆盖')
  flatCollision.metadata.grade={id,sourceFloor:floor,supports:track.contacts.map(({side,start,end})=>({side,start,end}))}
  // Walking has already solved the knees, heels and toes. Keep the actor
  // system for live colliders but disable its second flat-floor correction.
  actor.floor=null
  track.contacts=[]
  for(const [t,f] of flatCollision.frames.entries()){
    const a=f.actors[0],j=after.frames[t].actors[0].joints
    if(a.rotations)a.rotations=rotatedLegs(a,j)
    a.joints=j
  }
  const project=structuredClone(flatCollision)
  const {rigid,scene:host,environment}=project.systems
  const water=get(environment.surfaces,waterId),rb=get(rigid.bodies,bedId)
  const terrain=get(host.scene.bodies,bedId)
  check(water?.kind==='water'&&rb?.mode==='static'&&terrain?.collision==='floor','需要静态地面和水域')
  check(rb.position.every(x=>x===0)&&rb.rotation.every((x,i)=>x===identity[i])&&
    terrain.position.every(x=>x===0)&&terrain.rotation.every((x,i)=>x===identity[i])&&
    terrain.scale.every(x=>x===1)&&!terrain.track,'本接法需要世界坐标下的静态地面')
  const {shapes,fit}=fitBed({sample,body:bedId,bounds:water.bounds,floor,cell})
  const before=water.depth
  // The environment supports one scalar depth. Preserve the initial wave
  // speed; otherwise changing the contact depth also alters propagation.
  check(Number.isFinite(water.y)&&before>0,'请指定原水面高度与水深')
  water.speed??=Math.sqrt((environment.gravity??9.81)*before)
  water.depth=Math.max(before,water.y-fit.lowest)
  for(const f of project.frames)for(const side of ['Left','Right'])for(const pad of ['Foot','Toes']){
    const [x,,z]=f.actors[0].joints[side+pad]
    const [minX,minZ,maxX,maxZ]=water.bounds
    const radius=(track.rig?.[pad==='Foot'?'heel':'toe']??actor.rig?.[pad==='Foot'?'heel':'toe'])
    check(Math.min(x-minX,z-minZ,maxX-x,maxZ-z)>=radius,'落脚超出试算区，请扩展地面和水域后重算')
  }
  rb.shapes=shapes
  delete rb.shape
  const edit=get(host.layer.edits,bedId)
  if(edit)delete edit.proxies
  terrain.proxies=shapes.map(({size,offset,rotation},i)=>({kind:'box',origin:'sampled-slope',
    id:bedId+'/grade/'+i,size,position:offset,rotation,ground:true}))
  const base=host.scene.revision
  host.scene.revision=JSON.stringify([base,bedId,fit])
  host.layer.base=host.scene.revision
  const meta=project.metadata
  Object.assign(meta.grade,{bedId,fit,uniformWaterDepth:water.depth,originalDepth:before})
  if(meta.extension)meta.extension={...meta.extension,bed:'compound-sloped-boxes',floor:null}
  meta.description='已按本次走位贴坡。刚体用倾斜盒近似，水域为统一深度。换位请从源镜头重新计算。'
  project.title=(source.title??'浅滩')+' · 贴坡联动'
  return {project,flatCollision}
}

// Signed sphere-to-union clearance in world metres, including cell edges.
export function bedClearance(shapes){
  const parts=shapes.map(s=>({
    inv:new Quaternion(...(s.rotation??identity)).invert(),center:point(...s.offset),
    half:point(...s.size).multiplyScalar(.5)
  }))
  return (p,r)=>{
    let gap=Infinity
    const v=new Vector3()
    for(const {inv,center,half} of parts){
      v.fromArray(p).sub(center).applyQuaternion(inv)
      const x=Math.abs(v.x)-half.x,y=Math.abs(v.y)-half.y,z=Math.abs(v.z)-half.z
      const d=Math.hypot(Math.max(x,0),Math.max(y,0),Math.max(z,0))+Math.min(Math.max(x,y,z),0)
      gap=Math.min(gap,d-r)
    }
    return gap
  }
}
