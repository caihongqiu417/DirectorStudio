import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Raycaster,Vector3} from 'three'
import {blank,compile,deg,dist,mid,rotate,Session,walk,walker,type XYZ,type XZ} from '../../sdk/index.js'
import {buildAssembly} from '../../sdk/assembly/index.js'
import {Palette,TextureBank,disposeGeometry} from '../../renderer/kit.js'
import {primitive} from '../../renderer/routes.js'

function near(actual:number,expected:number){
  assert.ok(Math.abs(actual-expected)<1e-5,`测得 ${actual}，预期 ${expected}`)
}

const straight:XZ[]=[[-5,0],[5,0]]
const cases:{
  label:string,points:XZ[],segment:number,yaw:number,t:number,thickness:number,
  width:number,height:number,levels?:number,shifted?:boolean
}[]=[
  {label:'直墙',points:straight,segment:0,yaw:0,t:.5,thickness:.28,width:1.5,height:2.2},
  {label:'薄墙窄门',points:straight,segment:0,yaw:37,t:.68,thickness:.08,width:.62,height:1.82},
  {label:'两层偏门',points:straight,segment:0,yaw:-126,t:.29,thickness:.9,width:2.1,height:2.6,levels:2},
  {label:'转角后斜墙',points:[[-7,0],[0,0],[6,8]],segment:1,yaw:15,t:.6,thickness:.4,width:1.4,height:2},
  {label:'端点开口向内避让',points:straight,segment:0,yaw:90,t:0,thickness:.3,width:1.1,height:2,shifted:true},
]

// 不载入贴图或 WebGL。对项目真实的三角面发射射线，再独立检查 SDK 的行人碰撞。
for(const c of cases)test(c.label+' · 从正反两面检验门洞、两侧墙板与门楣',()=>{
  const session=new Session(blank()),origin:XYZ=[8,0,-12]
  const {points,segment,yaw,t,thickness,width,height,levels}=c
  const edge='p'+segment
  const result=buildAssembly(compile(session.world),{origin,points,yaw},{
    height:3,thickness,levels,openings:[{edge,t,width,height}],
  })
  const preview=session.propose(result.ops,'检查门洞')
  assert.equal(session.world.nodes.length,0)
  assert.equal(result.passages.length,1)
  const door=result.passages[0]
  assert.equal(door.edge,edge)
  near(door.width,width)
  near(door.height,height)
  const world=(p:XZ):XZ=>{
    const [x,z]=rotate(p,yaw)
    return [origin[0]+x,origin[2]+z]
  }
  const a=world(points[segment]),b=world(points[segment+1])
  const requested=mid(a,b,t)
  if(c.shifted){
    assert.ok(dist(requested,door.point)>width/2)
    assert.ok(result.feedback.some(f=>f.kind==='warning'&&f.edge===edge))
  }else near(dist(requested,door.point),0)
  const [nx,nz]=door.normal
  near(Math.hypot(nx,nz),1)
  near((b[0]-a[0])*nx+(b[1]-a[1])*nz,0)
  const at=(x:number,y:number,z:number):XYZ=>[door.point[0]+nz*x+nx*z,y,door.point[1]-nx*x+nz*z]
  const site=compile(session.approve(preview.id))
  const root=new Group(),bank=new TextureBank(),pal=new Palette(site.world,bank)
  try{
    for(const n of site.objects){
      if(n.body.kind!=='shape')continue
      const mesh=primitive(n.body,pal)
      mesh.position.fromArray(n.position)
      mesh.rotation.set(n.rotation[0]*deg,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ')
      mesh.scale.fromArray(n.scale)
      root.add(mesh)
    }
    root.updateMatrixWorld(true)
    const ray=(p:XYZ,v:XYZ,far=Infinity)=>new Raycaster(new Vector3(...p),new Vector3(...v),0,far)
      .intersectObject(root,true)[0]?.distance??Infinity
    near(ray(at(0,0,0),[0,1,0]),height)
    const reach=thickness/2+1
    for(const side of [-1,1]){
      near(ray(at(0,1,0),[side*nz,0,-side*nx]),width/2)
      const cast=(x:number,y:number)=>ray(at(x,y,side*reach),[-side*nx,0,-side*nz],2*reach)
      for(const x of [0,width/2-.01,.01-width/2])
        for(const y of [.01,1,height-.01])assert.equal(cast(x,y),Infinity)
      near(cast(0,height+.01),reach-thickness/2)
      // walk 会沿轴滑动。必须走到对面指定位置，不能仅检查离开起点。
      const cross=(x:number,h:number=walker.height)=>{
        const from=at(x,0,side*reach),to=at(x,0,-side*reach)
        const end=walk(site,from,to[0]-from[0],to[2]-from[2],walker.radius,walker.step,{height:h})
        return {end,to}
      }
      const {end,to}=cross(0)
      for(let i=0;i<3;i++)near(end[i],to[i])
      const blocked=(p:XYZ)=>{
        const z=(p[0]-door.point[0])*nx+(p[2]-door.point[1])*nz
        assert.ok(z*side>=thickness/2+walker.radius-1e-6,'行人穿入了实体')
      }
      blocked(cross(0,height+.01).end)
      for(const x of [-width/2-.04,width/2+.04]){
        near(cast(x,1),reach-thickness/2)
        blocked(cross(x).end)
      }
    }
  }finally{disposeGeometry(root);pal.dispose();bank.dispose()}
})

test('净空不足、墙段太短或轮廓越界时不能给出可确认的开口',()=>{
  const session=new Session(blank()),site=compile(session.world)
  const tryDoor=(width:number,height:number,points:XZ[]=straight)=>
    buildAssembly(site,{points},{height:3,openings:[{edge:'p0',t:.5,width,height}]})
  assert.throws(()=>tryDoor(2*walker.radius,2.2))
  assert.throws(()=>tryDoor(1.5,walker.height-.01))
  assert.throws(()=>tryDoor(1.5,2.2,[[0,0],[1.5,0]]))
  const edge=site.world.terrain.span/2
  assert.throws(()=>tryDoor(1.5,2.2,[[edge-5,0],[edge+1,0]]))
  assert.equal(session.preview,undefined)
  assert.equal(session.world.nodes.length,0)
})
