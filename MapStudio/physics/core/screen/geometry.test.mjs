// Run directly with node geometry.test.mjs. No engine, browser or GPU.
import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {renderBodies} from './geometry.mjs'
import {cameraFit,raster} from './raster.mjs'

const identity=[0,0,0,1]
const quarter=[0,0,Math.SQRT1_2,Math.SQRT1_2]
const take=(...frames)=>[{frames}]
const at=(id,x,y,z)=>({id,position:[x,y,z],rotation:identity})
const ball=(id,x,y,z)=>({...at(id,x,y,z),shape:{type:'sphere',radius:.06}})
const image=(draw,frame,meshes)=>Buffer.from(draw(frame,true,true,meshes))
const palm=(x,y,z)=>({palm:[x,y,z],rotation:identity,pads:{grip:[x+.01,y+.01,z]},
  fingers:{index:[[x+.02,y,z],[x+.045,y+.01,z]],thumb:[[x,y+.03,z],[x+.02,y+.05,z]]}})
const actors=[{id:'first',hands:{left:palm(-.18,1,0),right:palm(-.1,1.18,.1)}},
  {id:'second',joints:{},hands:{left:palm(.18,1,0),right:palm(.1,1.18,.1)}}]

test('组合形状直接使用世界位姿，保留归属和完整尺寸',()=>{
  const input=[{...at('prop',50,40,30),mode:'dynamic',rotation:quarter,shape:{type:'box',size:[4,4,4]},
    proxies:[{...at('lid',1,2,3),kind:'box',size:[.5,.02,.5]},
      {...at('rim',1,2.1,3),kind:'cylinder',size:[.2,.6,.2],rotation:quarter},
      {...at('cap',1,2.3,3),kind:'sphere',size:[.2,.3,.4]}]}]
  const source=structuredClone(input),problems=new Set(),result=renderBodies(input,problems)
  assert.deepEqual(input,source)
  assert.equal(problems.size,0)
  assert.equal(result.length,3)
  assert(result.every(p=>p.id==='prop'&&p.mode==='dynamic'&&!p.ground))
  assert.deepEqual(result.map(p=>p.proxyId),['lid','rim','cap'])
  assert.deepEqual(result[0].position,[1,2,3])
  assert.deepEqual(result[0].rotation,identity)
  assert.deepEqual(result[1].shape,{type:'cylinder',radius:.1,height:.6})
  assert.equal(result[2].shape.radius,.2)
  result[0].position[0]=99
  assert.deepEqual(input,source)
})

test('仅有刚体时把局部形状转到世界，场景已提供的世界坐标不重复变换',()=>{
  const body={...at('fixture',2,3,4),rotation:quarter,mode:'dynamic'}
  const local={type:'box',halfExtents:[.1,.2,.3],offset:[1,0,0],rotation:quarter}
  const mark={type:'ball',radius:.2,offset:[0,-1,0]}
  const [a,b]=renderBodies([{...body,shapes:[local,mark]}])
  assert(Math.hypot(a.position[0]-2,a.position[1]-4,a.position[2]-4)<1e-8)
  assert(Math.abs(a.rotation[2]-1)<1e-8)
  assert.equal(b.shape.type,'sphere')
  assert(Math.abs(b.position[0]-3)<1e-8)
  const [world]=renderBodies([{...body,shapes:[local,mark],proxies:[{...local,position:[2,4,4]}]}])
  assert.deepEqual(world.position,[2,4,4])
  assert(Math.abs(world.rotation[3]-Math.SQRT1_2)<1e-8)
  assert.equal(renderBodies([{...body,shape:local}])[0].position[1],4)
})

test('兼容普通尺寸与半长，检查楼面和损坏形状，重复问题只记一次',()=>{
  const issues=new Set()
  const input=[{...at('floor',0,-.2,0),halfExtents:[5,.2,6]},
    {...at('dock',1,-.3,0),shape:{type:'box',size:[2,.1,2]},collision:'floor'},
    {...at('tilted',0,-.2,0),rotation:quarter,halfExtents:[5,.2,6]},
    {...at('bad',1,1,1),shape:{type:'cylinder',radius:-1,height:1}},
    {id:'mesh',proxies:[{kind:'box',size:[1,2,3],local:[0,0,0]},null]},
    {...at('skip',0,0,0),collision:'none'}]
  const result=renderBodies(input,issues)
  renderBodies(input,issues)
  assert.equal(issues.size,3)
  assert.deepEqual(result.map(b=>b.ground),[true,true,false])
  assert.deepEqual(result[0].shape,{type:'box',size:[10,.4,12]})
  assert([...issues].every(s=>/[\u4e00-\u9fff]/u.test(s)))
})

test('四手和移动道具按整段取景，远处布景不影响画幅，近景固定看手',()=>{
  const distant=ball('far',100,5,30)
  const first={actors,bodies:[ball('held',.05,1.12,0),distant]}
  const dropped={actors:[...actors].reverse(),bodies:[ball('held',.05,.06,0),distant]}
  const pair=take(first,dropped)
  const fit=cameraFit(pair),detail=cameraFit(pair,{handsOnly:true})
  assert(fit.span[0]<1&&fit.span[1]>1.15)
  assert(detail.close&&detail.span[1]<.4)
  assert.deepEqual(detail.actorIds,['first','second'])
  assert.deepEqual(detail,cameraFit(take({actors}),{handsOnly:true}))
  for(const angle of [0,1,2,3]){
    const draw=raster(detail,230,150,angle,.09)
    const shot=image(draw,{actors})
    assert.deepEqual(shot,image(draw,{actors:dropped.actors}))
    assert.notDeepEqual(shot,image(draw,{actors:[actors[0]]}))
    assert.notDeepEqual(shot,image(draw,{actors:[actors[1]]}))
  }
})

test('骨架可与手部同时显示，缺少关节时仍保留已有手指链',()=>{
  const body={...actors[0],joints:{Head:[0,1.65,0],Pelvis:[0,.9,0],Chest:[0,1.29,0],LeftHand:[-.2,1,0]}}
  const frame={actors:[body]},fit=cameraFit(take(frame))
  const draw=raster(fit,240,160,0)
  assert(!fit.close)
  assert.notDeepEqual(image(draw,frame),image(draw,{actors:[{...body,hands:{}}]}))
  assert.notDeepEqual(image(draw,frame),image(draw,{actors:[actors[0]]}))
})

test('圆柱朝向影响轮廓，旧版独立页面只嵌入 raster 也能复现',()=>{
  const b={...at('tube',0,.45,0),shape:{type:'cylinder',radius:.08,height:.52}}
  const front={bodies:[b]},side={bodies:[{...b,rotation:quarter}]},fit=cameraFit(take(front,side))
  const plain=raster(fit,200,160,1)
  const copy=runInNewContext('('+raster.toString()+')')(fit,200,160,1)
  assert.notDeepEqual(image(plain,front),image(plain,side))
  assert.deepEqual(image(plain,side),image(copy,side))
  assert.deepEqual(image(plain,front),image(copy,front))
})

test('网格按缩放、旋转、平移顺序绘制，替代同一物体的所有代理，缺数据时保留代理',()=>{
  const fit={center:[0,.4,0],span:[1,1,1]},draw=raster(fit,200,150,0)
  const bodies=[ball('prop',-.3,.3,.1),ball('prop',.3,.3,.1)]
  const pose={...at('prop',.1,.4,0),geometry:'mesh',scale:[2,1,1],rotation:quarter}
  const f={bodies,meshPoses:[pose]}
  const mesh=positions=>({mesh:{primitives:[{positions,indices:[0,1,2]}]}})
  const local=mesh([0,0,0,.12,0,0,0,.15,0])
  const world=mesh([.1,.4,0,.1,.64,0,-.05,.4,0])
  const expected=image(draw,{meshPoses:[{...at('prop',0,0,0),geometry:'mesh'}]},world)
  assert(image(draw,f,local).equals(expected))
  assert.notDeepEqual(expected,image(draw,f))
  assert.notDeepEqual(expected,image(draw,{}))
  assert.deepEqual(image(draw,f,{}),image(draw,f))
  assert.deepEqual(image(draw,f,mesh([])),image(draw,f))
})

test('按实际水底与世界波高画水，开关水面不影响水上前景',()=>{
  const grid={kind:'water',bounds:[-.5,-.5,.5,.5],nx:3,nz:3,dx:.5,dz:.5,y:0}
  const floor={...at('floor',0,-.15,0),ground:true,shape:{type:'box',size:[4,.1,4]}}
  const frame={fields:[grid],bodies:[floor]}
  const fit=cameraFit(take(frame))
  assert(Math.abs(fit.floorY+.1)<1e-6)
  const draw=raster(fit,180,140,2)
  const calm=image(draw,frame)
  const dry=Buffer.from(draw(frame,true,false))
  const wave=image(draw,{...frame,fields:[{...grid,height:[0,0,0,0,.045,0,0,0,0]}]})
  assert.notDeepEqual(calm,dry)
  assert.notDeepEqual(calm,wave)
  const raised={...frame,bodies:[floor,ball('prop',0,.1,0)]}
  const wet=image(draw,raised)
  const air=Buffer.from(draw(raised,true,false))
  assert(wet.some((v,i)=>i%4!==3&&v===air[i]&&air[i]!==dry[i]&&v!==calm[i]))
  assert.deepEqual(calm,image(draw,frame))
})
