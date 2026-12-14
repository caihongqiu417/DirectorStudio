// Portable glTF 2.0. The scene remains in SDK right-handed metres until the
// target application imports it. Each part is selectable by its owning prop.
import {BoxGeometry,BufferGeometry,Float32BufferAttribute,Quaternion,Vector3} from 'three'
import {bytesOf} from '../pack.mjs'

export const check=(condition,reason)=>{if(!condition)throw Error(reason)}
const size={SCALAR:1,VEC3:3,VEC4:4,MAT4:16}
const align=n=>Math.ceil(n/4)*4
export function asset(){
  const doc={asset:{version:'2.0',generator:'Cine Physics'},scene:0,scenes:[{nodes:[0]}],
    nodes:[],buffers:[],bufferViews:[],accessors:[],meshes:[],materials:[]}
  const chunks=[]
  let offset=0
  function accessor(values,type,componentType=5126,extent=false){
    const step=size[type],count=values.length/step
    check(Number.isInteger(count)&&count>0&&values.every(Number.isFinite),'无效的模型数组')
    const Type=componentType===5126?Float32Array:componentType===5123?Uint16Array:Uint32Array
    const packed=new Type(values)
    check(packed.every(Number.isFinite),'数值超出模型精度')
    const data=new Uint8Array(packed.buffer)
    const bufferView=doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.length})-1
    chunks.push([offset,data])
    offset+=align(data.length)
    const entry={bufferView,componentType,count,type}
    if(extent){
      entry.min=Array(step).fill(Infinity)
      entry.max=Array(step).fill(-Infinity)
      for(const [j,v] of packed.entries()){
        entry.min[j%step]=Math.min(entry.min[j%step],v)
        entry.max[j%step]=Math.max(entry.max[j%step],v)
      }
    }
    return doc.accessors.push(entry)-1
  }
  function mesh(name,positions,indices,color,joints){
    const total=positions.length/3
    check(indices.length%3===0&&indices.every(i=>Number.isInteger(i)&&i>=0&&i<total),'三角面编号无效')
    const geometry=new BufferGeometry()
    geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const attributes={POSITION:accessor(positions,'VEC3',5126,true),NORMAL:accessor(geometry.attributes.normal.array,'VEC3')}
    if(joints){
      check(joints.length===total,'蒙皮顶点数量不符')
      attributes.JOINTS_0=accessor(joints.flatMap(i=>[i,0,0,0]),'VEC4',5123)
      attributes.WEIGHTS_0=accessor(joints.flatMap(()=>[1,0,0,0]),'VEC4')
    }
    if(color.length===total*3)attributes.COLOR_0=accessor(color,'VEC3')
    const material=doc.materials.push({name,doubleSided:true,pbrMetallicRoughness:{
      baseColorFactor:color.length===3?[...color,1]:[1,1,1,1],metallicFactor:0,roughnessFactor:.71}})-1
    const primitive={attributes,indices:accessor(indices,'SCALAR',total<65536?5123:5125),material}
    return doc.meshes.push({name,primitives:[primitive]})-1
  }
  function finish(){
    doc.buffers=[{byteLength:offset}]
    const json=bytesOf(doc),n=align(json.length),bin=new Uint8Array(28+n+offset)
    const view=new DataView(bin.buffer)
    const u32=(at,value)=>view.setUint32(at,value,true)
    u32(0,0x46546c67);u32(4,2);u32(8,bin.length);u32(12,n);u32(16,0x4e4f534a)
    bin.fill(32,20,20+n);bin.set(json,20);u32(20+n,offset);u32(24+n,0x004e4942)
    for(const [start,chunk] of chunks)bin.set(chunk,28+n+start)
    return bin
  }
  return {doc,accessor,mesh,finish}
}
export function solid(name,positions,indices,color){
  const {doc,mesh,finish}=asset()
  doc.nodes.push({name,mesh:mesh(name,positions,indices,color)})
  return finish()
}
export function block(name,dimensions,color){
  check(dimensions.length===3&&dimensions.every(x=>Number.isFinite(x)&&x>0),'无效的道具尺寸')
  const g=new BoxGeometry(...dimensions)
  return solid(name,Array.from(g.attributes.position.array),Array.from(g.index.array),color)
}
const anatomy={Pelvis:['','Spine'],Spine:['Pelvis','Chest'],Chest:['Spine','Neck'],Neck:['Chest','Head'],Head:['Neck']}
for(const side of ['Left','Right']){
  const chain=(parent,names)=>names.forEach((n,i)=>anatomy[side+n]=[i?side+names[i-1]:parent,names[i+1]?side+names[i+1]:null])
  chain('Pelvis',['Thigh','Shin','Foot','Toes'])
  chain('Chest',['UpperArm','Forearm','Hand'])
}
const all=Object.keys(anatomy)
const vector=p=>new Vector3(...p)
const up=new Vector3(0,1,0)
const qarray=q=>q.toArray()
const consistent=(q,old)=>old&&q.dot(old)<0?new Quaternion(...qarray(q).map(v=>-v)):q
export function mannequin(frames,fps,feet={}){
  check(frames.length>1&&fps>0&&frames.every(j=>all.every(k=>j[k]?.length===3&&j[k].every(Number.isFinite))),'缺少连续全身骨架')
  const {doc,accessor,mesh,finish}=asset()
  const origins=frames.map(j=>[j.Pelvis[0],0,j.Pelvis[2]])
  const times=accessor(frames.map((_,i)=>i/fps),'SCALAR',5126,true)
  const motion={name:'Performance',channels:[],samplers:[]}
  const tracks={},bind=[]
  for(const [index,name] of all.entries()){
    const [parent,end]=anatomy[name]
    const world=[],directions=[],positions=[],rotations=[]
    for(const [t,j] of frames.entries()){
      const p=vector(j[name])
      let q=parent?tracks[parent].world[t]:new Quaternion()
      if(end){
        const axis=vector(j[end]).sub(p)
        check(axis.length()>.001,'骨段长度太小')
        const d=axis.normalize()
        q=new Quaternion().setFromUnitVectors(t?directions[t-1]:up,d)
        if(t)q.multiply(world[t-1])
        directions.push(d)
      }
      world.push(q)
      const inv=parent?tracks[parent].world[t].clone().invert():new Quaternion()
      positions.push(p.sub(vector(parent?j[parent]:origins[t])).applyQuaternion(inv).toArray())
      rotations.push(consistent(inv.multiply(q),rotations.at(-1)))
    }
    tracks[name]={world}
    const node={name,translation:positions[0],rotation:qarray(rotations[0])}
    doc.nodes.push(node)
    if(parent)(doc.nodes[all.indexOf(parent)].children??=[]).push(index)
    for(const [path,values,type] of [['translation',positions,'VEC3'],['rotation',rotations.map(qarray),'VEC4']]){
      const sampler=motion.samplers.push({input:times,output:accessor(values.flat(),type),interpolation:'LINEAR'})-1
      motion.channels.push({sampler,target:{node:index,path}})
    }
    const p=vector(frames[0][name]).sub(vector(origins[0]))
    // Geometry is authored in the first actor-local pose.
    const q=world[0].clone().invert(),r=p.multiplyScalar(-1).applyQuaternion(q)
    const {x,y,z,w}=q
    bind.push(1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),0,2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w),0,
      2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y),0,r.x,r.y,r.z,1)
  }
  const v=[],f=[],skin=[],colors=[]
  const p0=frames[0]
  const unit=(vector(p0.LeftThigh).distanceTo(vector(p0.LeftShin))+vector(p0.LeftShin).distanceTo(vector(p0.LeftFoot)))/.82
  function shape(bone,start,finish,rx,rz,color,flat=.44,profile=null){
    const a=vector(start),offset=vector(finish).sub(a),length=offset.length()
    const rot=new Quaternion().setFromUnitVectors(up,offset.clone().normalize())
    const first=skin.length
    const slices=profile?32:14
    const rings=profile??[[0,.09],[.06,flat],[.2,.92],[.42,1],[.77,.85],[.94,flat],[1,.09]]
    for(const [row,[s,r]] of rings.entries()){
      for(let i=0;i<slices;i++){
        const angle=i*Math.PI*2/slices
        const x=rx*unit*r*Math.cos(angle),z=rz*unit*r*Math.sin(angle)
        const pt=new Vector3(x,s*length,z).applyQuaternion(rot).add(a).sub(vector(origins[0]))
        v.push(...pt.toArray());skin.push(all.indexOf(bone));colors.push(...color)
        if(row){
          const b=first+(row-1)*slices,j=b+i,k=b+(i+1)%slices
          f.push(j,j+slices,k,k,j+slices,k+slices)
        }
      }
    }
    for(let i=1;i<slices-1;i++){
      const top=first+(rings.length-1)*slices
      f.push(first,first+i,first+i+1,top,top+i+1,top+i)
    }
  }
  const coat=[.045,.49,.42],pants=[.066,.129,.23],warm=[.95,.56,.19],boot=[.05,.07,.105],ivory=[.9,.77,.61]
  const extend=(a,b,r)=>vector(a).lerp(vector(b),r).toArray()
  const limb=(a,b,x,z,c)=>shape(a,extend(p0[a],p0[b],-.085),extend(p0[a],p0[b],1.07),x,z,c,.72)
  limb('Pelvis','Spine',.14,.11,pants)
  limb('Spine','Chest',.147,.104,coat)
  limb('Chest','Neck',.169,.108,coat)
  limb('Neck','Head',.058,.055,warm)
  const head=vector(p0.Head)
  shape('Head',head.clone().addScaledVector(up,-.05*unit).toArray(),head.clone().addScaledVector(up,.17*unit).toArray(),.086,.095,ivory,.67)
  for(const s of ['Left','Right']){
    shape('Chest',p0.Neck,p0[s+'UpperArm'],.064,.065,coat,.83)
    shape('Pelvis',p0.Pelvis,p0[s+'Thigh'],.09,.094,pants,.84)
    limb(s+'UpperArm',s+'Forearm',.05,.047,coat)
    limb(s+'Forearm',s+'Hand',.04,.041,warm)
    shape(s+'Hand',p0[s+'Hand'],extend(p0[s+'Forearm'],p0[s+'Hand'],1.37),.037,.032,ivory)
    limb(s+'Thigh',s+'Shin',.075,.07,pants)
    limb(s+'Shin',s+'Foot',.052,.046,pants)
    const foot=s+'Foot',a=p0[foot],b=p0[s+'Toes']
    const balls=feet[foot]
    if(!balls){limb(foot,s+'Toes',.048,.039,boot);continue}
    const length=vector(a).distanceTo(vector(b))
    const heel=balls[0].radius,toe=balls.at(-1).radius
    check([heel,toe].every(r=>Number.isFinite(r)&&r>0)&&Math.abs(heel-toe)<length,'鞋底球形代理不适用')
    // Surface tangent to the two endpoint spheres. Preserve both contact radii
    // in metres and keep the measured joint keys intact throughout the shot.
    const split=Math.asin((heel-toe)/length),rings=[]
    const half=Math.PI/2-.001
    for(const [offset,r,lo,hi] of [[0,heel,-half,split],[length,toe,split,half]]){
      for(let i=0;i<=12;i++){
        const angle=lo+(hi-lo)*i/12
        rings.push([(offset+r*Math.sin(angle))/length,r*Math.cos(angle)])
      }
    }
    // Short arch between the two tangent rings. A single long triangle
    // spanning both supports can cut through a fold even if its ends clear it.
    const [l,r]=rings.slice(12,14)
    const arch=Math.min(.15*Math.min(heel,toe),.04*length)
    rings.splice(13,0,...[.2,.5,.8].map(t=>[l[0]*(1-t)+r[0]*t,l[1]*(1-t)+r[1]*t-arch]))
    shape(foot,a,b,1/unit,1/unit,boot,1,rings)
  }
  doc.nodes.push({name:'Suit',skin:0,mesh:mesh('Rehearsal',v,f,colors,skin)})
  doc.skins=[{skeleton:0,joints:all.map((_,i)=>i),inverseBindMatrices:accessor(bind,'MAT4')}]
  doc.scenes[0].nodes=[0,all.length]
  doc.animations=[motion]
  return {bytes:finish(),origins,names:all.slice(),clip:motion.name}
}
