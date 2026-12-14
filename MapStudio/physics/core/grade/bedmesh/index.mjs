import {createHash} from 'node:crypto'
const need=(v,r)=>{if(!v)throw Error(r)}
const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>x===b[i])
const aligned=b=>same(b.position,[0,0,0])&&same(b.rotation,[0,0,0,1])
const fixed=b=>['fixed','static'].includes(b.mode)

function validate(shape){
  const {positions:p,indices:f,edgeMode}=shape
  need(['fixed','raw'].includes(edgeMode),'内部边处理未指定')
  need(Array.isArray(p)&&p.length>=9&&p.length%3===0&&p.every(x=>Number.isFinite(Math.fround(x))),'顶点格式错误')
  need(Array.isArray(f)&&f.length&&f.length%3===0&&f.every(i=>Number.isSafeInteger(i)&&i>=0&&i<p.length/3),'地面索引越界')
  need(!shape.offset&&!shape.rotation,'请把偏移和旋转烘入局部网格')
  for(let k=0;k<f.length;k+=3){
    const axis=i=>[0,1,2].map(n=>Math.fround(p[3*f[k+i]+n])-Math.fround(p[3*f[k]+n]))
    const [a,b,c]=axis(1),[d,e,g]=axis(2)
    need(Math.hypot(b*g-c*e,c*d-a*g,a*e-b*d)>1e-12,'地面含退化三角形')
  }
}

// Use every face of the editor's selected static floor excerpt, including its
// authored borders. Never cull triangles on the basis of the walking route.
export function surfaceTake(take,{bodyId,edgeMode='fixed'}){
  const project=structuredClone(take)
  const {scene,rigid}=project.systems
  const found=scene.scene.bodies.filter(b=>b.id===bodyId)
  const matches=rigid.bodies.filter(b=>b.id===bodyId)
  const item=found[0],body=matches[0]
  need(found.length===1&&matches.length===1&&item.collision==='floor'&&fixed(body),'请选择单个固定地表')
  need(aligned(item)&&same(item.scale,[1,1,1])&&aligned(body),'仅支持同一世界坐标中的静态摘取面')
  need(body.shapes?.length&&body.shapes.every(s=>s.type==='box'&&s.ground&&
    s.friction==null&&s.restitution==null),'不能替换非地面或带单独材料的碰撞体')
  const raw=scene.scene.meshes[item.geometry]
  need(raw?.hash===item.geometry&&raw.primitives?.length===1,'请提供摘取的地面三角网格')
  need(createHash('sha256').update(JSON.stringify(raw.primitives[0])).digest('hex')===item.geometry,
    '可见地面已改变，请重新摘取')
  const {positions,indices}=raw.primitives[0]
  const shape={type:'bedmesh',ground:true,positions:positions.slice(),indices:indices.slice(),edgeMode}
  validate(shape)
  need(indices.length===3*raw.triangles,'地面三角形计数变化')
  body.shapes=[shape]
  return project
}

// The stock factory rejects the custom shape. Only this adapter intercepts
// its creation. The temporary descriptor is never registered in the world.
// Keep the source mesh in the config so snapshot signatures include geometry.
export function bedBackend(R,input){
  const config=structuredClone(input),mesh=new Map()
  for(const [i,b] of config.bodies.entries()){
    const shapes=b.shapes??[b.shape]
    if(!shapes.some(s=>s?.type==='bedmesh'))continue
    need(fixed(b)&&shapes.length===1,'网格地表必须是独立固定体')
    const s=shapes[0]
    validate(s)
    mesh.set(i,s)
    b.shapes=[{...s,type:'box',size:[1,1,1],adapter:'bedmesh/1'}]
  }
  need(mesh.size>0,'没有指定三角形地面')
  class Surface extends R.World{
    constructor(...args){super(...args);this.nextBody=0;this.surfaces=new Map()}
    createRigidBody(...args){
      const body=super.createRigidBody(...args)
      const shape=mesh.get(this.nextBody++)
      if(shape){
        need(body.isFixed(),'地面创建顺序变化')
        this.surfaces.set(body.handle,shape)
      }
      return body
    }
    createCollider(desc,parent){
      const s=this.surfaces.get(parent?.handle)
      if(s){
        need(parent.numColliders()===0&&desc.shape.type===R.ShapeType.Cuboid,'地面形状未匹配')
        const flags=s.edgeMode==='fixed'?R.TriMeshFlags.FIX_INTERNAL_EDGES:0
        need(Number.isSafeInteger(flags),'当前后端没有内部边处理')
        const d=R.ColliderDesc.trimesh(Float32Array.from(s.positions),Uint32Array.from(s.indices),flags)
        d.setFriction(desc.friction).setRestitution(desc.restitution)
        return super.createCollider(d,parent)
      }
      return super.createCollider(desc,parent)
    }
  }
  return {api:{...R,World:Surface},config}
}
