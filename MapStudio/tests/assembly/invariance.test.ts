import test from 'node:test'
import assert from 'node:assert/strict'
import {Session,blank,compile,deg,horizontal,rotate,type XYZ,type XZ} from '../../sdk/index.js'
import {buildAssembly,reviseAssembly,type AssemblyParameters,type AssemblyResult,type AssemblySketch} from '../../sdk/assembly/index.js'

type Pose={origin:XYZ,yaw:number}
const identity:Pose={origin:[0,0,0],yaw:0}
// 修前在世界坐标量长，10 米经此变换成为 10.000000000000002 米，4 跨被分成 5 跨。
const extraBay:Pose={origin:[-40.1,0,20],yaw:41.5}
// 直角正好是 6 个 15°。修前在这个朝向取整会把半径不变的弯廊多切一段。
const extraTurn:Pose={origin:[-27.2,0,24.1],yaw:5}
const poses:Pose[]=[
  {origin:[18.75,0,-19.6],yaw:0},
  {origin:[0,0,0],yaw:-116.25},
  {origin:[-21.8,0,-13.3],yaw:218.75},
  {origin:[22.7,0,16.4],yaw:-72},
]

function near(actual:number,expected:number,key:string){
  assert.ok(Math.abs(actual-expected)<1e-9,`${key} 实测 ${actual}，预期 ${expected}`)
}
function checkPose(ref:AssemblyResult,placed:AssemblyResult,{origin,yaw}:Pose){
  const label=`原点 ${origin.join(', ')} 米，朝向 ${yaw}°`
  assert.equal(placed.nodes.length,ref.nodes.length,label)
  const keys=Object.keys(ref.children).sort()
  assert.deepEqual(Object.keys(placed.children).sort(),keys,label)
  assert.equal(placed.length,ref.length,label)
  assert.equal(placed.grade,ref.grade,label)
  assert.equal(placed.passages.length,ref.passages.length,label)
  for(const [i,p] of ref.passages.entries()){
    const door=placed.passages[i],point=rotate(p.point,yaw),normal=rotate(p.normal,yaw)
    near(door.point[0],origin[0]+point[0],label)
    near(door.point[1],origin[2]+point[1],label)
    near(door.normal[0],normal[0],label)
    near(door.normal[1],normal[1],label)
  }
  const before=new Map(ref.nodes.map(n=>[n.id,n]))
  const after=new Map(placed.nodes.map(n=>[n.id,n]))
  for(const key of keys){
    const {id,...metadata}=ref.children[key]
    const {id:target,...actual}=placed.children[key]
    assert.deepEqual(actual,metadata,key)
    const a=before.get(id)!,b=after.get(target)!
    // 求解器在局部空间生成的尺寸、材质与斜切轮廓应逐项完全相等。
    assert.deepEqual(b.body,a.body,label+' '+key)
    assert.deepEqual(b.scale,a.scale,key)
    const [x,z]=rotate(horizontal(a.position),yaw)
    near(b.position[0],origin[0]+x,key)
    near(b.position[1],a.position[1],key)
    near(b.position[2],origin[2]+z,key)
    near(b.rotation[0],a.rotation[0],key)
    near(b.rotation[2],a.rotation[2],key)
    near(Math.sin((b.rotation[1]-a.rotation[1]-yaw)*deg/2),0,key)
  }
}

function sweep(label:string,sketch:AssemblySketch,parameters:AssemblyParameters,first:Pose=extraBay){
  test(label+' · 平移旋转只改世界变换',()=>{
    const site=compile(blank())
    const ref=buildAssembly(site,{...sketch,...identity},parameters)
    assert.ok(ref.nodes.length>0)
    for(const pose of [first,...poses]){
      const result=buildAssembly(site,{...sketch,...pose},parameters)
      checkPose(ref,result,pose)
    }
  })
}
const line:AssemblySketch={points:[[0,0],[10,0]]}
sweep('恰好四跨的直墙',line,{bay:2.5})
sweep('偏心开口随墙转向',line,{height:3.4,levels:2,openings:[{edge:'p0',t:.31,width:1.4,height:2.3}]})
sweep('恰好四跨的上坡栈道',line,{kind:'deck',rise:3,bay:2.5})
sweep('反向斜坡与转角接头',{points:[[9,2],[1,-4],[-5,4]]},
  {kind:'corridor',height:2.6,lift:4.2,rise:-3,bay:2,levels:2})
sweep('凹形闭环多层拉伸',{points:[[-7,4],[-7,-4],[7,-4],[7,0],[2,0],[2,4]],closed:true},
  {kind:'solid',height:4.1,levels:3})
for(const [arm,smooth,height,yaw] of [[16,.75,3,5],[10,.8,2.4,8],[22,.5,4.5,10]]){
  const points:XZ[]=[[-arm,0],[0,0],[0,arm]]
  sweep(`弯廊臂长 ${arm} 米，圆角系数 ${smooth}，层高 ${height} 米`,{points},
    {kind:'corridor',smooth,height,lift:.8},{...extraTurn,yaw})
}

test('转动已有弯廊沿用每个子件的 ID 和局部尺寸，预览不增删零件',()=>{
  const session=new Session(blank())
  const old=buildAssembly(compile(session.world),{...identity,points:[[-16,0],[0,0],[0,16]]},
    {kind:'corridor',smooth:.75,lift:.8})
  const world=session.approve(session.propose(old.ops,'画弯廊').id)
  const rotated=reviseAssembly(compile(world),old.recipe,{sketch:extraTurn})
  const draft=session.propose(rotated.ops,'转动弯廊')
  try{
    checkPose(old,rotated,extraTurn)
    assert.deepEqual(rotated.children,old.children)
    assert.deepEqual(draft.diff.added,[])
    assert.deepEqual(draft.diff.removed,[])
    assert.equal(draft.diff.modified.length,world.nodes.length)
  }finally{session.discard(draft.id)}
  assert.equal(session.world,world)
})
