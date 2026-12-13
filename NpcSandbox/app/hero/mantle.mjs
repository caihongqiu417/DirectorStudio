import * as T from 'three'
import {regalia} from './regalia.mjs'

// A double row of cloth pinned to the back of the two shoulder guards.
// Sample wind and step pressure at the work frame. Each row sees the wave
// later than the row above it. A cut or reverse seek needs no previous pose.
export function mantle(look,group,face){
  const {silk,shade,sash,trim,stone}=regalia[look]
  const frost=look==='azurite',fire=look==='cinnabar',moon=look==='harborWoman'
  const split=moon||frost
  const height=moon?.98:frost?.87:fire?.95:1.16
  const spread=moon?.37:frost?.39:fire?.31:.44
  const ink=new T.Color(split?sash:silk),shadow=new T.Color(split?silk:shade)
  const piping=new T.Color(trim)
  const line=new T.Color(stone)
  const rows=34,sections=split?4:2
  const widths=[-1,-.94,-.9,-.79,-.71,-.42,0,.43,.72,.79,.91,.95,1]
  const columns=widths.length
  const colors=[],index=[]
  for(let j=0;j<sections;j++)for(let r=0;r<=rows;r++){
    const u=r/rows,slim=j>=2
    for(let i=0;i<columns;i++){
      const w=Math.abs(widths[i]),k=colors.length/3
      const core=(slim?ink:shadow).clone().lerp(slim?shadow:ink,u*.84)
      const c=w===1?line:w>.9||w>.71&&w<.86?piping:core
      const light=(.71+.38*u)*(.91+.12*Math.sin(7*w+4*u))
      colors.push(light*c.r,light*c.g,light*c.b)
      if(r&&i)index.push(k-columns-1,k-1,k,k-columns-1,k,k-columns)
    }
  }
  const geometry=new T.BufferGeometry()
  const positions=new T.BufferAttribute(new Float32Array(colors.length),3).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position',positions)
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setIndex(index)
  const mat=new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,roughness:.48,metalness:.14})
  const mesh=new T.Mesh(geometry,mat)
  mesh.name='TrailingSilk'
  mesh.frustumCulled=false
  group.add(mesh)
  const {bones,boneInverses}=face.skeleton
  const anchor=[1,-1].map(s=>{
    const i=bones.findIndex(b=>b.name===(s===1?'clavicleL':'clavicleR'))
    const point=new T.Vector3(s*(split?.112:.145),split?1.228:1.358,split?-.032:-.095)
    const local=point.applyMatrix4(boneInverses[i])
    const matrix=new T.Matrix4()
    return inverse=>{
      matrix.multiplyMatrices(inverse,bones[i].matrixWorld)
      return local.clone().applyMatrix4(matrix)
    }
  })
  const inverse=new T.Matrix4()
  return (t,pos)=>{
    const {step,air=0}=pos
    const gait=step?Math.sin(Math.PI*step.phase)*Math.min(1,step.distance):0
    const lift=Math.min(.8,air)*.68+.21*gait+.19*(step?.catchStep||0)
    inverse.copy(group.matrixWorld).invert()
    const sockets=anchor.map(pin=>pin(inverse))
    let k=0
    for(let j=0;j<sections;j++){
      const slim=j>=2,s=j%2?-1:1
      const pin=sockets[j%2]
      const free=split?(slim?.71:1):1
      for(let r=0;r<=rows;r++){
        const u=r/rows
        const phase=4.65*u-2.84*t+j*1.18
        const twist=Math.sin(phase*1.29)*u*(split?.91:.39)
        const width=split?(slim?.023:.059)*(.61+.52*Math.sin(u*2.57)):(.113+u*.129)
        const side=spread*u**.82*(split?1:.38)
        const x=pin.x+s*(side*(slim?1.31:1)+.062*Math.sin(phase)*u)
        const z=pin.z-(split?.14:.16)*Math.sin(u*1.84)-(.16+lift*.72+(slim?.15:0))*u+.054*u*Math.sin(phase+.72)
        const y=pin.y-(height-lift*.52)*free*u+.13*u*Math.sin(phase*1.23)
        for(const w of widths){
          const hem=.064*(split?w:Math.abs(w))*u**8
          const fold=Math.cos(5.4*w+u*2.65)*(split?.006:.032)
          const h=y+hem+w*width*Math.sin(twist)
          // Let the hem spread over the ground during a low landing.
          positions.setXYZ(k++,x+s*w*width*Math.cos(twist),Math.max(.044,h),z-fold+Math.min(0,h-.044))
        }
      }
    }
    positions.needsUpdate=true
    geometry.computeVertexNormals()
  }
}
