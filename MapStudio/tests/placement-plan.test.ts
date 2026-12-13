import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,compile,planPlacement,readWorld,rotate,Session,settle,
  type NewNode,type PlacementInput,type PlacementSize,type XYZ} from '../sdk/index.js'
import {Building} from '../app/building.js'
import {switchDraft} from '../app/drafts.js'

const siteOf=(...nodes:NewNode[])=>compile(readWorld({...blank(),nodes}))
function prop(point:XYZ,asset='crate',yaw=0):PlacementInput{
  return {piece:{id:'moving',name:'摆件',body:{kind:'prop',asset},rotation:[0,yaw,0]},
    hit:{point},mode:'free',step:.5,lift:0}
}
function near(a:number,b:number){assert.ok(Math.abs(a-b)<1e-8,a+' ≠ '+b)}
function same(a:XYZ,b:XYZ){for(let j=0;j<3;j++)near(a[j],b[j])}
const bar:PlacementSize={height:1,radius:.62,bounds:[{width:3,depth:.24,low:0}]}

test('自定义高度、非等比缩放和变体的实测外框与支撑查询、最终碰撞体一致',()=>{
  const site=siteOf(),item=site.library.get('pipes')!
  for(const [variant,box] of item.bounds!.entries()){
    const height=1.7,input=prop([4,0,-3],'pipes',-62)
    input.piece.body={kind:'prop',asset:'pipes',height,variant}
    input.piece.scale=[1.5,.8,2.3]
    input.lift=.16
    let calls=0
    const {node,guide}=planPlacement(site,input,(hit,size)=>{
      calls++
      const b=size.bounds![size.variant??0]
      near(size.yaw!,-62)
      near(size.height,height*.8)
      near(b.width*size.height,box.width*height*1.5)
      near(b.depth*size.height,box.depth*height*2.3)
      near(size.radius,item.radius*height/item.height*2.3)
      return settle(site,hit,size)
    })
    const obstacle=siteOf(node).obstacles[0]
    assert.equal(calls,1)
    near(guide.yaw,obstacle.yaw)
    near(guide.width,obstacle.half[0]*2)
    near(guide.depth,obstacle.half[1]*2)
    near(guide.low+guide.origin[1],obstacle.low)
    near(guide.high+guide.origin[1],obstacle.high)
    same(guide.origin,[4,.16,-3])
  }
})

test('先吸附到指定米网格再量落脚高度，移动到安全处后撤去旧参考线，查询不改工程',()=>{
  const s=new Session({...blank(),terrain:{form:'hills',relief:12,span:90}}),base=s.world
  const site=compile(base),point:XYZ=[1.21,site.ground.height([1.21,-2.23]),-2.23]
  for(const [step,x,z] of [[.25,1.25,-2.25],[1,1,-2],[2,2,-2]]){
    const input=prop(point,'books')
    input.step=step;input.mode='grid';input.lift=.12
    const h=site.ground.height([x,z])
    assert.notEqual(point[1],h)
    const result=planPlacement(site,input,(hit)=>{
      same(hit.point,[x,h,z])
      return {point:hit.point,shift:0}
    })
    same(result.node.position,[x,.12,z])
    same(result.guide.origin,[x,h+.12,z])
    const line=result.guide.guide!
    near(line.b[0]-line.a[0],step)
    const shifted=planPlacement(site,input,hit=>{
      same(hit.point,[x,h,z])
      return {point:[x+.25,site.ground.height([x+.25,z]),z],shift:.25}
    })
    assert.equal(shifted.guide.guide,undefined)
    near(shifted.node.position[0],x+.25)
    near(shifted.node.position[1],.12)
    assert.match(shifted.hint!,/0\.25/)
  }
  assert.equal(s.world,base)
  assert.equal(s.preview,undefined)
  assert.equal(s.revision,0)
})

test('白模从石墩顶吸到地面网格，重新测量新位置并保留主动抬升',()=>{
  const site=siteOf({id:'post',name:'石墩',position:[.79,0,0],body:{kind:'shape',width:.2,depth:.2,height:2}})
  const input:PlacementInput={piece:{id:'piece',name:'方块',body:{kind:'shape',width:.16,height:.16,depth:.16}},
    hit:{id:'post',point:[.79,2,0]},mode:'grid',step:2,lift:.12}
  const free=planPlacement(site,{...input,mode:'free'})
  same(free.guide.origin,[.79,2.12,0])
  const floor=planPlacement(site,input)
  same(floor.guide.origin,[0,.12,0])
  same(site.ground.groundPose(floor.node).position,floor.guide.origin)
  const bridge=siteOf(...site.world.nodes,{id:'cross',name:'桥',body:{kind:'path',points:[[0,-8],[0,8]],
    use:'bridge',width:1}})
  const deck=bridge.ground.floor([0,0],2)
  assert.ok(deck>bridge.ground.height([0,0]))
  same(planPlacement(bridge,input).guide.origin,[0,deck+.12,0])
  same(planPlacement(bridge,input,undefined,()=>undefined).guide.origin,[0,deck+.12,0])
  const measured=planPlacement(bridge,input,undefined,([x,z],ceiling)=>{
    near(x,0);near(z,0)
    assert.ok(ceiling>=input.hit.point[1])
    return {point:[x,1.37,z],normal:[0,1,0]}
  })
  same(measured.guide.origin,[0,1.49,0])
  same(bridge.ground.groundPose(measured.node).position,measured.guide.origin)
})

test('四边与斜放使用完整旋转轮廓，窄边朝外时保持原位',()=>{
  const site=siteOf(),limit=site.world.terrain.span/2
  for(const axis of [0,2])for(const sign of [-1,1])for(const angle of [0,45,90,-37]){
    const yaw=angle+(axis===2?90:0),point:XYZ=[0,0,0]
    point[axis]=sign*(limit-.21)
    const result=settle(site,{point},{...bar,yaw})
    assert.equal(result.shift===0,angle===90)
    for(const x of [-1.5,1.5])for(const z of [-.12,.12]){
      const [u,v]=rotate([x,z],yaw)
      assert.ok(Math.abs(result.point[0]+u)<=limit+1e-8)
      assert.ok(Math.abs(result.point[2]+v)<=limit+1e-8)
    }
  }
})

test('旋转后才会相撞的矩形、圆柱和真实间隙由朝向决定',()=>{
  for(const yaw of [0,90,-37,127])for(const shape of ['box','cylinder'] as const){
    const [x,z]=rotate([.8,0],yaw)
    const site=siteOf({id:'post',name:'立柱',position:[x,0,z],rotation:[0,yaw,0],
      body:{kind:'shape',shape,width:.4,depth:.4,height:1}})
    const result=settle(site,{point:[0,0,0]},{...bar,yaw})
    assert.ok(result.shift>0)
    const [u,v]=rotate([x-result.point[0],z-result.point[2]],-yaw)
    assert.ok(Math.abs(u)>=1.7-1e-8||Math.abs(v)>=.32-1e-8)
    assert.equal(settle(site,{point:[0,0,0]},{...bar,yaw:yaw+90}).shift,0)
  }
})

test('吸边造成的精确接触不触发再次避障，真正压入 1 毫米时仍应移开',()=>{
  for(const yaw of [0,30,45,60,90,120,135,180,221,258,-34]){
    const site=siteOf({id:'wall',name:'矮墙',position:[17,0,8],rotation:[0,yaw,0],
      body:{kind:'shape',shape:'box',width:1,depth:8,height:1}})
    const item=site.library.get('crate')!,reach=.5+item.height*item.bounds![0].width/2
    const point=(distance:number):XYZ=>{
      const [x,z]=rotate([distance,0],yaw)
      return [17+x,0,8+z]
    }
    const touching=planPlacement(site,{...prop(point(reach+.06),'crate',yaw),mode:'edge'})
    assert.ok(touching.guide.guide,'yaw='+yaw+' '+touching.hint)
    same(touching.guide.origin,point(reach))
    const inside=planPlacement(site,prop(point(reach-.001),'crate',yaw))
    assert.match(inside.hint!,/移开/)
  }
})

function desk(){
  const parent:NewNode={id:'table',name:'桌子',position:[3.12,.17,-1.85],rotation:[0,37,0],scale:[1.5,1.2,.85],
    body:{kind:'prop',asset:'desk',height:.84}}
  const s=new Session({...blank(),nodes:[parent]}),site=compile(s.world)
  const y=.17+.84*1.2
  const at=(u:number,v:number):XYZ=>{
    const [x,z]=rotate([u,v],37)
    return [3.12+x,y,-1.85+z]
  }
  function place(asset:string,variant:number,x=.25,lift=0){
    const input=prop(at(x,-.06),asset,51)
    input.hit.id='table'
    input.piece.body={kind:'prop',asset,variant,height:.16}
    input.piece.scale=[1.1,1.3,.9]
    input.mode='grid';input.step=2;input.lift=lift
    return planPlacement(site,input,(hit,size)=>settle(site,hit,size,
      ([a,b])=>({id:'table',point:[a,y,b],normal:[0,1,0]})))
  }
  return {s,site,place,at}
}

test('转动并非均匀缩放的桌上免吸世界网格，旧变体编号与实测最低点按承托面换算',()=>{
  const {s,site,place,at}=desk()
  for(const [asset,v] of [['books',1],['books',21],['condenser',1]] as const){
    const {node,guide}=place(asset,v)
    const boxes=site.library.get(asset)!.bounds!,box=boxes[v%boxes.length]
    assert.equal(node.rest,'table')
    assert.equal(node.snap,'absolute')
    near(node.rotation[1],14)
    near(guide.width,box.width*.16*1.1)
    near(guide.depth,box.depth*.16*.9)
    near(guide.low,box.low*.16*1.3)
    assert.equal(guide.guide,undefined)
    const p=s.propose([{op:'insert',node}]),placed=compile(p.world).byId.get(node.id)!
    same(placed.position,guide.origin)
    const [x,y,z]=at(.25,-.06)
    same(placed.position,[x,y-guide.low,z])
    near(placed.rotation[1],51)
    s.discard(p.id)
  }
  assert.equal(s.revision,0)
})

test('承托者也按实际变体的台面换算，绕父轴旋转后世界落点保持不变',()=>{
  for(const variant of [0,1]){
    const host:NewNode={id:'host',name:'承托模型',body:{kind:'prop',asset:'books',variant,height:1.6},
      position:[2.2,0,1.12],rotation:[0,75,0]}
    const site=siteOf(host),top=site.library.get('books')!.tops![variant][0]
    const [x,y,z]=top.center.map(c=>c*1.6)
    const [u,v]=rotate([x,z],75)
    const input=prop([2.2+u,y,1.12+v],'bowl')
    input.piece.body={kind:'prop',asset:'bowl',height:.026}
    input.hit.id='host';input.mode='grid'
    const {node}=planPlacement(site,input,(hit,size)=>settle(site,hit,size,
      ([a,b])=>({id:'host',point:[a,y,b],normal:[0,1,0]})))
    assert.equal(node.rest,'host')
    const placed=siteOf(host,node).byId.get(node.id)!
    same(placed.position,input.hit.point)
    near(placed.rotation[1],0)
  }
})

test('桌边越界要在预览时发现，主动抬高的物件不会错误绑定台面',()=>{
  const {s,place,at}=desk()
  assert.throws(()=>place('books',1,1.565),/边缘|越界|放不稳/)
  const {node,guide}=place('books',1,.25,.03)
  assert.equal(node.rest,undefined)
  const [x,y,z]=at(.25,-.06)
  same(guide.origin,[x,y+.03,z])
  const p=s.propose([{op:'insert',node}])
  same(compile(p.world).byId.get(node.id)!.position,guide.origin)
  s.discard(p.id)
})

test('已有预览里的同桌物品也占用局部空间，拒绝叠入后原令牌仍有效',()=>{
  const {s,place,at}=desk()
  const p=s.propose([{op:'insert',node:place('books',1).node}])
  const input=prop(at(.25,-.06),'bowl')
  input.piece.id='other';input.hit.id='table'
  assert.throws(()=>planPlacement(compile(p.world),input,hit=>({...hit,shift:0})),/间距|重叠/)
  assert.equal(s.preview,p)
  s.discard(p.id)
  assert.equal(s.revision,0)
})

test('倾斜、无效高度和无效支撑参数在查询时拒绝',()=>{
  const site=siteOf(),input=prop([0,0,0])
  assert.throws(()=>planPlacement(site,{...input,lift:NaN}))
  for(const rotation of [[1,0,0],[0,0,-2]] as XYZ[])
    assert.throws(()=>planPlacement(site,{...input,piece:{...input.piece,rotation}}),/直立/)
  for(const bad of [{yaw:NaN},{height:0},{radius:Infinity}])
    assert.throws(()=>settle(site,input.hit,{...bar,...bad}))
})

test('连放保持每次点击的型号与设置，前后切换后可分叉，整组仅确认一次',async()=>{
  const s=new Session(blank()),base=s.world
  const b=new Building({name:'书',body:{kind:'prop',asset:'books',variant:6}})
  b.repeat=true;b.mode='grid';b.step=.5
  b.next={...b.next,yaw:43,scale:1.25,lift:.09,tint:'#987654'}
  async function revise(pieces:ReturnType<Building['recall']>){
    if(!s.preview)return s.propose(b.insert(pieces),'连放')
    const prior=s.preview
    assert.equal(prior.id,b.token)
    await switchDraft(s,prior,b.ops,b.insert(pieces),'连放',async()=>{},p=>{b.token=p.id})
    assert.throws(()=>s.approve(prior.id),/过期/)
    return s.preview!
  }
  async function click(x:number){
    const site=compile(s.preview?.world??s.world)
    const {node,hint}=b.sample(site,{point:[x,0,0]},(h,size)=>settle(site,h,size))
    assert.ok(!site.byId.has(node.id))
    const p=await revise(b.all.concat(node))
    b.accept(node,p.id,hint)
    assert.deepEqual(p.world.nodes,b.all)
    return node
  }
  async function rewind(count:number){
    const p=await revise(b.recall(count))
    b.count=count
    assert.deepEqual(p.world.nodes,b.all)
  }
  const a=await click(-3.13),second=await click(2.09)
  same(a.position,[-3,.09,0])
  same(a.scale,[1.25,1.25,1.25])
  assert.equal(a.tint,'#987654')
  assert.ok(a.body.kind==='prop'&&a.body.variant===6)
  b.choose({name:'灯',body:{kind:'light'}})
  const light=await click(4)
  same(light.rotation,[0,43,0])
  same(light.position,[4,2,0])
  same(light.scale,[1,1,1])
  assert.equal(light.tint,'#ffffff')
  await rewind(1)
  assert.ok(b.canRedo)
  await rewind(3)
  assert.deepEqual(b.all,[a,second,light])
  await rewind(2)
  b.choose({name:'方块',body:{kind:'shape'}})
  const branch=await click(-5)
  assert.equal(b.canRedo,false)
  assert.deepEqual(b.all,[a,second,branch])
  assert.throws(()=>b.recall(4))
  assert.throws(()=>b.recall(0))
  assert.equal(s.world,base)
  assert.equal(s.revision,0)
  s.approve(b.token!)
  assert.deepEqual(s.history,['连放'])
  assert.deepEqual(s.world.nodes,[a,second,branch])
  s.approve(s.undo().id)
  assert.equal(s.world,base)
  s.approve(s.redo().id)
  assert.deepEqual(s.world.nodes,b.all)
})
