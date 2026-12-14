// Optional, per-preview backend. The caller supplies its own initialized Rapier.
import {build} from '../../../rigid/world.mjs'
import {pose} from '../../../rigid/math.mjs'
import {Vector3} from 'three'
import {ConvexHull} from 'three/addons/math/ConvexHull.js'
const fail=(ok,why)=>{if(!ok)throw Error(why)}
function pointCloud(take,id){
  const scene=take.systems.scene?.scene
  const item=scene?.bodies?.find(p=>p.id===id)
  const mesh=scene?.meshes?.[item?.geometry]
  fail(mesh?.primitives?.length&&item.scale.every(n=>Number.isFinite(n)&&n>0),'需要有固定缩放的道具网格')
  const points=new Map()
  for(const p of mesh.primitives){
    fail(p.indices?.length&&p.indices.length%3===0,'缺少道具三角面')
    for(const i of p.indices){
      const v=item.scale.map((s,k)=>Math.fround(s*p.positions[3*i+k]))
      fail(v.every(Number.isFinite),'道具顶点无效')
      points.set(v.join(','),v)
    }
  }
  fail(points.size>=4&&points.size<=100000,'道具顶点数量超出范围')
  return [...points.values()]
}
export function minimum(points,position,rotation,floor=0){
  const [x,y,z,w]=rotation
  const yy=1-2*(x*x+z*z),yx=2*(x*y+w*z),yz=2*(y*z-w*x)
  let low=Infinity
  for(const p of points)low=Math.min(low,yx*p[0]+yy*p[1]+yz*p[2])
  return 1000*(position[1]-floor+low)
}
function exactShape(R,vertices){
  const hull=new ConvexHull().setFromPoints(vertices.map(p=>new Vector3(...p)))
  const index=new Map(),points=[],faces=[]
  for(const face of hull.faces){
    let edge=face.edge
    do{
      const vertex=edge.head().point
      if(!index.has(vertex)){index.set(vertex,index.size);points.push(...vertex.toArray())}
      faces.push(index.get(vertex))
      edge=edge.next
    }while(edge!==face.edge)
  }
  return R.ColliderDesc.convexMesh(new Float32Array(points),new Uint32Array(faces))
}
function massCenter(R,shape,mass){
  const world=new R.World({x:0,y:0,z:0})
  try{
    fail(shape,'不能建立凸包')
    const rb=world.createRigidBody(R.RigidBodyDesc.dynamic())
    const collider=world.createCollider(shape.setMass(mass),rb)
    fail(collider&&collider.volume()>1e-12,'道具体积无效')
    const {x,y,z}=rb.localCom()
    return [x,y,z]
  }finally{world.free()}
}

export function surfaceLanding(source,R,{hull=true,hz,prediction,contactHz,onStep}={}){
  const project=structuredClone(source)
  const rigid=project.systems.rigid
  const id=rigid?.releaseBody
  const spec=rigid?.bodies?.find(b=>b.id===id)
  const floor=rigid?.bodies?.find(b=>b.ground)
  fail(id&&spec?.mode==='dynamic'&&rigid.firstFree>=1&&rigid.bodies.length===2&&
    floor?.shape.type==='box'&&floor.mode==='fixed'&&!floor.rotation&&spec.shapes?.length===1&&spec.shapes[0].type==='box',
    '仅支持一件松手道具与一块水平固定地面')
  const y=floor.position[1]+floor.shape.size[1]/2
  const points=pointCloud(project,id)
  const convex=!hull?null:hull==='exact'?exactShape(R,points):R.ColliderDesc.convexHull(new Float32Array(points.flat()))
  if(hz!=null){
    fail(Number.isFinite(hz)&&hz>=project.fps&&hz<=project.fps*240,'子步频率无效')
    rigid.hz=hz
  }
  if(prediction!=null){
    fail(Number.isFinite(prediction)&&prediction>0,'预测距离无效')
    rigid.prediction=prediction
  }
  if(contactHz!=null){
    fail(Number.isFinite(contactHz)&&contactHz>0,'接触频率无效')
    rigid.contactHz=contactHz
  }
  if(hull){
    const com=massCenter(R,convex,spec.mass)
    // releaseSystem uses the weighted local offset to derive launch velocity.
    // Actual convex geometry remains at the model origin.
    spec.shapes[0].offset=com
    rigid.hullMesh=project.systems.scene.scene.bodies.find(b=>b.id===id).geometry
  }
  function factory(config){
    let frame,k
    class Observed extends R.World{
      createCollider(desc,body){
        if(hull&&body?.isDynamic()){
          desc.shape=convex.shape
          desc.setTranslation(0,0,0)
          desc.setRotation({x:0,y:0,z:0,w:1})
        }
        return super.createCollider(desc,body)
      }
      step(...args){
        super.step(...args)
        if(!onStep)return
        let target
        this.forEachRigidBody(b=>{if(b.isDynamic())target=b})
        const col=target.collider(0)
        let impulse=0
        this.contactPairsWith(col,other=>this.contactPair(col,other,m=>{
          for(let j=0;j<m.numContacts();j++)impulse+=m.contactImpulse(j)
        }))
        const state=pose(target)
        const gapMm=minimum(points,state.position,state.rotation,y)
        const steps=Math.ceil(frame.dt*config.hz-1e-9)
        onStep({tick:frame.tick,step:++k,steps,impulse,gapMm,...state})
      }
    }
    const sim=build({...R,World:Observed},config)
    return {...sim,step(f){frame=f;k=0;return sim.step(f)}}
  }
  return {project,overrides:{rigid:factory},points,floorY:y,id}
}
