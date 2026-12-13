import test,{type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {Group,Raycaster,Vector3} from 'three'
import {Session,blank,compile,deg,dist,horizontal,mid,rotate,v3,walk,walker,type XZ} from '../../sdk/index.js'
import {buildAssembly,walkingSite,type AssemblyParameters,type AssemblySketch} from '../../sdk/assembly/index.js'
import {Palette,TextureBank,disposeGeometry} from '../../renderer/kit.js'
import {primitive} from '../../renderer/routes.js'

function near(actual:number,expected:number,where:string){
  assert.ok(Math.abs(actual-expected)<1e-5,`${where}，实测 ${actual} 米，预期 ${expected} 米`)
}

/** 直接对当前快照的全部可见面打射线，包括容易误挡行人的立柱、栏杆与顶棚。 */
function scene(t:TestContext,sketch:AssemblySketch,options:AssemblyParameters){
  const session=new Session(blank())
  const result=buildAssembly(compile(session.world),sketch,options)
  const proposal=session.propose(result.ops,'检查步行和净空')
  const world=session.approve(proposal.id)
  const site=walkingSite(compile(world),[result])
  const root=new Group(),bank=new TextureBank(),pal=new Palette(world,bank)
  t.after(()=>{disposeGeometry(root);pal.dispose();bank.dispose()})
  for(const n of site.objects){
    if(n.body.kind!=='shape')continue
    const mesh=primitive(n.body,pal)
    mesh.position.fromArray(n.position)
    mesh.rotation.set(n.rotation[0]*deg,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ')
    mesh.scale.fromArray(n.scale)
    root.add(mesh)
  }
  root.updateMatrixWorld(true)
  const surface=(p:XZ,y:number,direction:1|-1)=>{
    const ray=new Raycaster(new Vector3(p[0],y,p[1]),new Vector3(0,direction,0))
    return ray.intersectObject(root,true)[0]?.point.y??Infinity
  }
  // 间隔不超过 0.19 米。沿同一条路线往返，保留每步返回的高度，禁止中途传送。
  function follow(points:XZ[],start:number,end:number){
    let feet=v3(points[0],start)
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i]
      const count=Math.ceil(dist(a,b)/.19)
      for(let k=1;k<=count;k++){
        const p=mid(a,b,k/count)
        const where='XZ '+p.map(v=>v.toFixed(3)).join(', ')
        feet=walk(site,feet,p[0]-feet[0],p[1]-feet[2])
        near(dist(horizontal(feet),p),0,'行人偏离路线 '+where)
        // 端点正好在 Float32 网格外边界，射线改在每段内部核对。
        if(k<count){
          near(surface(p,feet[1]+.3,-1),feet[1],'脚底与可见面不符 '+where)
          assert.ok(surface(p,feet[1]+.3,1)-feet[1]>=walker.height,'可见净高不足 '+where)
        }
      }
    }
    near(feet[1],end,'终点高度')
  }
  function roundTrip(points:XZ[],start:number,end=start){
    follow(points,start,end)
    follow(points.toReversed(),end,start)
  }
  return {site,surface,roundTrip}
}

for(const rise of [3,-3])test('斜向栈道往返并逐步对照铺面，高差 '+rise+' 米',t=>{
  const points:XZ[]=[[-6,0],[6,0]],yaw=-34,lift=rise>0?0:3
  const {roundTrip}=scene(t,{points,yaw,origin:[0,0,0]},{kind:'deck',rise,lift,roof:false,gap:0})
  roundTrip(points.map(p=>rotate(p,yaw)),lift,lift+rise)
})

test('坡道转角有平接头，双向连走两段',t=>{
  const points:XZ[]=[[-10,0],[0,0],[0,10]]
  const {roundTrip,surface}=scene(t,{points},{kind:'corridor',lift:1,rise:3,gap:0})
  for(const p of [[-1,0],[0,1]] as XZ[])near(surface(p,3,-1),2.5,'转角平台')
  roundTrip(points,1,4)
})

test('架空通道上下各走一遍，板底限制身高，桥脚有碰撞',t=>{
  const points:XZ[]=[[-6,0],[6,0]]
  const {roundTrip,site,surface}=scene(t,{points},{kind:'deck',lift:2.2,thickness:.25,bay:2.5})
  roundTrip(points,2.2)
  near(surface([0,0],0,1),1.95,'从地面量桥下净高')
  for(const s of [-1,1]){
    const cross=(x:number,height:number)=>walk(site,[x,0,s*3],0,-s*6,walker.radius,walker.step,{height})
    const end=cross(0,1.94)
    near(end[2],-s*3,'通过桥底')
    near(end[1],0,'没有吸到桥面')
    assert.ok(cross(0,1.96)[2]*s>0,'高于底板净空应被挡住')
    assert.ok(cross(1.2,walker.height)[2]*s>0,'横穿桥脚应被挡住')
  }
})

test('三层走廊分别从本层出发，脚底与头顶均不串层',t=>{
  const points:XZ[]=[[-5,1],[5,1]]
  const {roundTrip,surface}=scene(t,{points},{kind:'corridor',levels:3,height:2.5,lift:.2,thickness:.25})
  for(let i=0;i<3;i++){
    const y=.2+i*2.75
    near(surface([1,1],y+.1,1)-y,2.5,'层内净高')
    roundTrip(points,y)
  }
})

test('弯廊沿曲线中部通过，转角内外不断板',t=>{
  const points:XZ[]=[[-16,0],[0,0],[0,16]]
  const {roundTrip}=scene(t,{points},{kind:'corridor',smooth:.75,lift:3,width:3})
  // 用独立的二次曲线走过折角，不把求解器吐出的板件中心直接当作测试轨迹。
  const r=16*.42*.75
  for(const side of [-.55,0,.55]){
    const arc=Array.from({length:11},(_,i):XZ=>{
      const u=i/10,k=side/Math.hypot(1-u,u)
      return [-r*(1-u)**2-u*k,r*u*u+(1-u)*k]
    })
    roundTrip([[-16,side],...arc,[-side,16]],3)
  }
})

test('有顶长跨坡道在高端仍能走通，不能被水平包围盒挡住',t=>{
  const points:XZ[]=[[0,0],[10,0]]
  const {roundTrip,surface}=scene(t,{points},{kind:'corridor',rise:4,bay:5,height:2.2,gap:0})
  const p:XZ=[4.5,0]
  const floor=surface(p,2,-1)
  near(floor,1.8,'坡面')
  assert.ok(surface(p,2,1)-floor>walker.height)
  roundTrip(points,0,4)
})

test('倾斜板缝处脚底命中端面，保留毫米级分缝',t=>{
  const {surface,site}=scene(t,{points:[[0,0],[10,0]]},{kind:'corridor',lift:3,rise:3,gap:.012})
  for(const x of [2.4949,2.5,2.503,2.509]){
    const p:XZ=[x,0]
    near(site.ground.floor(p,3.75),surface(p,4.2,-1),'板缝 '+x)
  }
})
