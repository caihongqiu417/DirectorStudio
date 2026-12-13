// 只在独立预览中使用。SDK 不导入 Three.js 或任何宿主资源。
import * as T from 'three'
import type {FxCommand,FxFrame,FxPoint} from './index.js'

const v=(p:FxPoint)=>new T.Vector3(p.x,p.y,p.z)
function geometry(c:FxCommand,camera:T.Camera){
  const vertices:number[]=[],colors:number[]=[],indices:number[]=[]
  const m=c.material
  const main=new T.Color(m.color).multiplyScalar(m.emission)
  const rim=new T.Color(m.edge).multiplyScalar(m.emission)
  const eye=camera.position
  function vertex(p:T.Vector3,color:T.Color,a=1){
    vertices.push(p.x,p.y,p.z)
    colors.push(color.r,color.g,color.b,a*c.opacity)
  }
  if(c.primitive==='disc'){
    for(const p of c.points)vertex(v(p),main)
    for(let j=2;j<c.points.length-1;j++)indices.push(0,j-1,j)
  }else if(c.primitive==='strip'){
    let last:T.Vector3|undefined
    const profile=[-1,-.48,-.32,.12,.43,1]
    for(let i=0;i<c.points.length;i++){
      const p=v(c.points[i])
      const tangent=v(c.points[Math.min(i+1,c.points.length-1)]).sub(v(c.points[Math.max(0,i-1)]))
      const side=tangent.cross(eye.clone().sub(p)).normalize()
      if(last&&last.dot(side)<0)side.negate()
      if(!side.lengthSq()&&last)side.copy(last)
      last=side
      const width=c.widths[i]
      const k=i*profile.length
      for(let j=0;j<profile.length;j++){
        const f=profile[j]
        const color=j===2?rim:j===1?main.clone().lerp(rim,.64):main
        vertex(p.clone().addScaledVector(side,f*width),color,[0,.84,1,.97,.62,0][j])
        if(i>0&&j){
          const b=k+j,a=b-profile.length
          indices.push(a-1,a,b,b,b-1,a-1)
        }
      }
    }
  }else{
    const a=v(c.points[0]),b=v(c.points[1]),axis=b.clone().sub(a).normalize()
    const perp=axis.clone().cross(Math.abs(axis.y)<.9?new T.Vector3(0,1,0):new T.Vector3(1,0,0)).normalize()
    const across=axis.clone().cross(perp).normalize()
    const center=a.clone().lerp(b,m.surface==='crystal'?.34:.5)
    vertex(a,main.clone().multiplyScalar(.36),.75)
    vertex(b,rim)
    for(let j=0;j<4;j++){
      const angle=j*Math.PI/2,rad=c.widths[0]*.61
      const p=center.clone().addScaledVector(perp,rad*Math.cos(angle)).addScaledVector(across,rad*Math.sin(angle))
      vertex(p,j===1?rim:main.clone().multiplyScalar(j===3?.37:1))
      const k=j+2,n=2+(j+1)%4
      indices.push(0,n,k,1,k,n)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,4))
  g.setIndex(indices)
  return g
}

export class Display {
  readonly root=new T.Group()
  draw(f:FxFrame,camera:T.Camera,solo?:string){
    for(const node of this.root.children){
      const m=node as T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>
      m.geometry.dispose()
      m.material.dispose()
    }
    this.root.clear()
    for(const c of f.commands){
      if(solo&&c.layerId!==solo)continue
      // 棱体是闭合的，背面再叠一次会把浅色粒子冲成纯白。开放的带面才双面绘制。
      const mat=new T.MeshBasicMaterial({transparent:true,side:c.primitive==='facet'?T.FrontSide:T.DoubleSide,vertexColors:true,
        blending:c.material.blend==='add'?T.AdditiveBlending:T.NormalBlending,
        depthTest:c.material.depthTest,depthWrite:c.material.depthWrite})
      mat.forceSinglePass=true
      const mesh=new T.Mesh(geometry(c,camera),mat)
      mesh.renderOrder=c.order;mesh.userData.layer=c.layerId
      this.root.add(mesh)
    }
  }
}

export function floor(scene:T.Scene){
  scene.background=new T.Color(0x34435c)
  scene.fog=new T.FogExp2(0x34435c,.062)
  const base=new T.Mesh(new T.PlaneGeometry(90,90),new T.MeshBasicMaterial({color:0x1c293b}))
  base.rotation.x=-Math.PI/2
  scene.add(base)
  const grid=new T.GridHelper(50,50,0x2d4356,0x253649)
  grid.position.y=.002;scene.add(grid)
  for(const r of [2.6,2.64,4.3]){
    const ring=new T.Mesh(new T.RingGeometry(r,r+.012,128),new T.MeshBasicMaterial({color:0x3a5066}))
    ring.rotation.x=-Math.PI/2;ring.position.y=.004;scene.add(ring)
  }
  const sky=new T.HemisphereLight(0xfff7f0,0xacb5dd,2.25)
  const key=new T.DirectionalLight(0xfff1dc,2.3)
  key.position.set(3,6,4)
  const edge=new T.DirectionalLight(0x90dcff,2.1)
  edge.position.set(-2,3,-5)
  scene.add(sky,key,edge)
}
