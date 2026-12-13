import * as T from 'three'
import { z } from 'zod'
export {contourDocument,containsPoint,proposeContour,redrawEdge,liftAt,previewContour,affectedByContour} from './contours'
export type {ContourLayer,ContourDocument,ContourEdit,ContourRequest,PlanePoint} from './contours'

const scalar=(lo:number,hi:number)=>z.number().finite().min(lo).max(hi)
export const brushSchema=z.strictObject({
  outline:z.array(z.tuple([scalar(-10000,10000),scalar(-10000,10000)])).min(2).max(1024),
  color:z.string().regex(/^#[\da-f]{6}$/i),
  rhythm:z.array(scalar(0,30)).min(1).max(32),
  size:scalar(.05,8).default(1.6), thickness:scalar(.002,.3).default(.035),
  depth:scalar(0,2).default(.24), life:scalar(.1,4).default(.85),
  count:scalar(1,64).int().default(32), noise:scalar(0,1).default(.22),
  residue:scalar(0,1).default(.18), seed:z.number().int().min(0).max(2147483647).default(71),
  quality:z.enum(['low','medium','high']).default('high')
})
export type BrushInput=z.input<typeof brushSchema>
export interface Anchors {origin:{x:number,y:number,z:number}; yaw?:number}
export function compileBrush(input:BrushInput){
  const settings=brushSchema.parse(input)
  const xs=settings.outline.map(p=>p[0]),ys=settings.outline.map(p=>p[1])
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys)
  const extent=Math.max(maxX-minX,maxY-minY)
  if(extent<1e-6)throw Error('请画一条有长度的线')
  const path=new T.CurvePath<T.Vector3>()
  let prev:T.Vector3|undefined
  for(const [x,y] of settings.outline){
    const p=new T.Vector3((x-(minX+maxX)/2)/extent,(y-(minY+maxY)/2)/extent,0)
    if(prev&&!prev.equals(p))path.add(new T.LineCurve3(prev,p))
    prev=p
  }
  const segments={low:32,medium:64,high:96}[settings.quality]
  const points=Array.from({length:segments+1},(_,i)=>{
    const u=i/segments,p=path.getPoint(u).multiplyScalar(settings.size)
    p.z=settings.depth*Math.sin(2*Math.PI*u)
    return p
  })
  const curve=new T.CatmullRomCurve3(points)
  const perBeat=Math.ceil(settings.count*({low:.25,medium:.6,high:1}[settings.quality]))
  return {settings,curve,segments,perBeat,end:Math.max(...settings.rhythm)+settings.life+settings.residue}
}
export type BrushRecipe=ReturnType<typeof compileBrush>
function random(id:number,seed:number){
  let h=Math.imul(id+1,0x9e3779b1)^seed
  h=Math.imul(h^(h>>>16),0x21f0aaad)
  return ((h^(h>>>15))>>>0)/4294967296
}
export function createBrushView(scene:T.Object3D){
  const group=new T.Group()
  scene.add(group)
  const mat=new T.MeshBasicMaterial({vertexColors:true})
  const body=new T.Mesh(new T.BufferGeometry(),mat)
  const sparks=new T.InstancedMesh(new T.OctahedronGeometry(1),new T.MeshBasicMaterial(),2048)
  sparks.frustumCulled=false
  group.add(body,sparks)
  let current:BrushRecipe|undefined,disposed=false
  const pose=new T.Object3D(),color=new T.Color(),white=new T.Color(1,1,1)
  function sample(recipe:BrushRecipe,time:number,anchors:Anchors){
    if(disposed||!Number.isFinite(time))throw Error('无效采样')
    const s=recipe.settings
    if(current!==recipe){
      const geometry=new T.TubeGeometry(recipe.curve,recipe.segments,s.thickness,s.quality==='low'?4:8,false)
      const normal=geometry.getAttribute('normal')
      const shades=new Float32Array(normal.count*3)
      for(let i=0;i<normal.count;i++){
        const diffuse=.72+.24*(normal.getY(i)*.8+normal.getZ(i)*.6)
        shades.fill(diffuse,3*i,3*i+3)
      }
      geometry.setAttribute('color',new T.BufferAttribute(shades,3))
      body.geometry.dispose()
      body.geometry=geometry
      current=recipe
    }
    group.position.set(anchors.origin.x,anchors.origin.y,anchors.origin.z)
    group.rotation.y=anchors.yaw??0
    let count=0,pulse=0
    s.rhythm.forEach((beat,b)=>{
      const age=time-beat
      if(age<0||age>=s.life+s.residue)return
      pulse=Math.max(pulse,Math.min(1,age/.08)*(1-Math.min(1,age/s.life))**.65)
      for(let i=0;i<recipe.perBeat;i++){
        const id=b*64+i,phase=random(id,s.seed)*6.283
        const u=random(id+2048,s.seed),delay=.12*s.life*u
        const t=age-delay,life=s.life*(.64+.24*u)
        if(t<=0||t>=life+s.residue)continue
        recipe.curve.getPointAt(u,pose.position)
        pose.position.x+=Math.cos(phase)*t*.55
        pose.position.y+=t*.55-.35*t*t
        pose.position.z+=Math.sin(phase)*t*.7+s.noise*(Math.sin(phase+t*6)-Math.sin(phase))
        const envelope=Math.min(1,t/.055)*Math.max(0,1-t/(life+s.residue))
        pose.scale.set(.025,.07,.025).multiplyScalar(envelope*s.size)
        pose.rotation.set(phase,t*2,phase+t)
        pose.updateMatrix()
        sparks.setMatrixAt(count,pose.matrix)
        sparks.setColorAt(count++,color.set(s.color).lerp(white,.25*u).multiplyScalar(.8*envelope))
      }
    })
    mat.color.set(s.color).multiplyScalar(.86*pulse)
    body.visible=pulse>.001
    sparks.count=count
    sparks.visible=count>0
    sparks.instanceMatrix.needsUpdate=true
    if(sparks.instanceColor)sparks.instanceColor.needsUpdate=true
    return {particles:count,drawCalls:Number(body.visible)+Number(sparks.visible)}
  }
  function dispose(){
    if(disposed)return
    disposed=true
    group.removeFromParent()
    body.geometry.dispose();mat.dispose();sparks.geometry.dispose();sparks.material.dispose();sparks.dispose()
  }
  return {sample,dispose}
}
