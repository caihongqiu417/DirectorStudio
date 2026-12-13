import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Session, blank, buildNavigation, compile, dist, doorPoint, horizontal, landing,
  rotate, v3, walk, worldXZ, type Compiled, type NewNode, type Op, type XYZ, type XZ } from '../../sdk/index.js'
import { planFrontages } from '../../sdk/playability/frontages.js'

const street:NewNode={id:'street',name:'路',body:{kind:'path',width:3,points:[[-18,0],[18,0]]}}
const house:NewNode={id:'home',name:'屋',position:[0,0,-8],body:{kind:'building',width:5,depth:4}}
function scene(nodes:NewNode[],extra:Op[]=[]){
  const session=new Session(blank('测试',405,'frontages'))
  const p=session.propose([...extra,...nodes.map(node=>({op:'insert' as const,node}))])
  session.approve(p.id)
  return session
}
function walkTo(site:Compiled,feet:XYZ,point:XZ){
  const [x,,z]=feet,dx=point[0]-x,dz=point[1]-z,n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.075))
  for(let i=0;i<n;i++)feet=walk(site,feet,dx/n,dz/n)
  assert.ok(dist(horizontal(feet),point)<1e-4,'未能步行到 '+point)
  return feet
}
function verify(site:Compiled,building:string) {
  const road=site.ground.decks.find(r=>r.route.door?.building===building)!
  assert.ok(road)
  const b=site.byId.get(building)!
  const side=road.route.door!.side, tread=doorPoint(b,side)
  assert.ok(dist(road.curve.at(1).point,tread)<1e-7)
  const start=road.curve.at(0).point
  const host=site.ground.decks.find(r=>r.node.id!==road.node.id&&!r.route.door&&r.curve.nearest(start).distance<1e-6)!
  assert.ok(host)
  const nav=buildNavigation(site,{worldId:site.world.id,markers:[
    {id:'in',path:road.node.id,t:1},{id:'out',path:host.node.id,t:host.curve.nearest(start).t},
  ]},{resolution:.125})
  assert.ok(nav.route('in','out'),building+': '+JSON.stringify(nav.rejections.filter(r=>r.source===road.node.id)))
  assert.ok(nav.route('out','in'))
  const inside=worldXZ(b,[0,0])
  let f=v3(inside,b.position[1]+landing*b.scale[1])
  for(const p of [tread,start,tread,inside])f=walkTo(site,f,p)
  assert.ok(Math.abs(f[1]-b.position[1]-landing*b.scale[1])<1e-4)
  return {id:building,approach:road.node.id,side,street:host.node.id,
    runM:road.curve.length,inside,streetPoint:start,roundTrip:'arrived'}
}

test('只连接单选临街建筑，预览可放弃，确认重开后双向步行及路网连通',()=>{
  const s=scene([street,house,{...house,id:'other',position:[10,0,-8]}])
  const before=s.world,site=compile(before)
  assert.deepEqual(planFrontages(site,[]),[])
  const ops=planFrontages(site,['missing','street','home','home'])
  assert.deepEqual(ops.map(o=>o.op),['replace','insert'])
  assert.deepEqual(planFrontages(site,['home']),ops)
  const p=s.propose(ops)
  assert.deepEqual(p.diff.modified,['home'])
  verify(compile(p.world),'home')
  s.discard(p.id)
  assert.equal(s.world,before)
  s.approve(s.propose(ops).id)
  const reopened=compile(new Session(JSON.parse(JSON.stringify(s.world))).world)
  verify(reopened,'home')
  assert.deepEqual(planFrontages(reopened,['home']),[])
})

test('平移、旋转、非单位缩放后仍从实际台阶接路；贯通建筑可用后门',()=>{
  for(const [scale,yaw,back] of [[.8,52,0],[1.6,116,0],[1.4,-32,1]]){
    const transform=(p:XZ):XZ=>{const q=rotate([p[0]*scale,p[1]*scale],yaw);return [q[0]+9,q[1]-6]}
    const s=scene([{...street,position:[9,0,-6],scale:[scale,1,scale],rotation:[0,yaw,0]},
      {...house,position:v3(transform([0,-8])),rotation:[0,yaw+back*180,0],scale:[scale,1,scale],
        body:{...house.body,kind:'building',entry:back?'through':'front'}}])
    const ops=planFrontages(compile(s.world),['home'])
    assert.equal(ops.length,1)
    const result=verify(compile(s.propose(ops).world),'home')
    assert.equal(result.side,back?'back':'front')
  }
})

test('门背向道路、锁定、隐藏、门太低、架空、路已抬高或路径被阻时不改工程',()=>{
  const cases:NewNode[][]=[
    [street,{...house,rotation:[0,180,0]}],[street,{...house,locked:true}],
    [street,{...house,visible:false}],[street,{...house,scale:[1,.5,1]}],
    [street,{...house,snap:'absolute',position:[0,3,-8]}],
    [{...street,position:[0,3,0]},house],
    [street,house,{id:'wall',name:'墙',body:{kind:'path',use:'wall',width:.5,points:[[-10,-3],[10,-3]]}}],
    [street,house,{id:'river',name:'水沟',body:{kind:'path',use:'river',width:.8,points:[[-10,-3],[10,-3]]}}],
  ]
  for(const nodes of cases)assert.deepEqual(planFrontages(compile(scene(nodes).world),['home']),[])
})

test('街道已贴合台阶时只开门，其后再试不增加副路',()=>{
  const s=scene([street,{...house,position:[0,0,-4]}])
  const ops=planFrontages(compile(s.world),['home'])
  assert.deepEqual(ops.map(o=>o.op),['replace'])
  const site=compile(s.approve(s.propose(ops).id))
  const b=site.byId.get('home')!,tread=doorPoint(b,'front')
  const f=walkTo(site,v3([0,-4],landing),tread)
  walkTo(site,f,[0,0])
  assert.deepEqual(planFrontages(site,['home']),[])
})

test('两栋连续处理贴路台阶时，均使用当前编译的路面；同批不重复铺路',()=>{
  const s=scene([street,{...house,id:'a',position:[-6,0,-4]},{...house,id:'b',position:[6,0,-4]}])
  const ops=planFrontages(compile(s.world),['a','b'])
  assert.deepEqual(ops.map(o=>o.op),['replace','replace'])
})

test('依街摆放的建筑保留锚，移动后门前路的门端跟随、街端保持原位',()=>{
  const s=scene([street,{...house,position:[0,0,0],rotation:[0,0,0],anchor:{path:'street',t:.45,side:8,face:true}}])
  const site=compile(s.approve(s.propose(planFrontages(compile(s.world),['home'])).id))
  const before=verify(site,'home'), home=site.world.nodes.find(n=>n.id==='home')!
  const moved=s.propose([{op:'replace',node:{...home,anchor:{...home.anchor!,t:.48}}}])
  const after=verify(compile(moved.world),'home')
  assert.equal(before.approach,after.approach)
  assert.deepEqual(before.streetPoint,after.streetPoint)
  assert.notDeepEqual(before.inside,after.inside)
  assert.deepEqual(new Set(moved.diff.modified),new Set(['home',before.approach]))
})

test('相同街道、门口与编译体型，只在移走挡门物件后连通',()=>{
  const s=scene([street,house,{id:'crate',name:'临时堆放',position:[0,0,-5.9],
    body:{kind:'shape',width:1.8,depth:1.2,height:2.2}}])
  assert.deepEqual(planFrontages(compile(s.world),['home']),[])
  const cargo=s.world.nodes.find(n=>n.id==='crate')!
  s.approve(s.propose([{op:'replace',node:{...cargo,position:[5,0,-5.9]}}]).id)
  const after=compile(s.propose(planFrontages(compile(s.world),['home'])).world)
  verify(after,'home')
})

test('陡坡不铺路，移开抬地笔刷后实走；预览和放弃保留原工程',()=>{
  const s=scene([street,{...house,position:[0,0,-11]},
    {id:'bank',name:'高岸',body:{kind:'patch',mode:'raise',amount:2.2,fade:.55,area:[[-9,-4],[9,-4],[9,-1.8],[-9,-1.8]]}}])
  const original=s.world
  assert.deepEqual(planFrontages(compile(original),['home']),[])
  const moved=s.propose([{op:'replace',node:{...original.nodes.find(n=>n.id==='bank')!,position:[0,0,15]}}])
  const independent=new Session(moved.world)
  const ops=planFrontages(compile(independent.world),['home'])
  assert.deepEqual(ops.map(o=>o.op),['replace','insert'])
  verify(compile(independent.propose(ops).world),'home')
  s.discard(moved.id)
  assert.equal(s.world,original)
})

test('门前中心受挡可换临街落点，两栋一起预览，仍能分别往返',()=>{
  const s=scene([street,{...house,id:'a',position:[-6,0,-9]},
    {...house,id:'b',position:[6,0,-9]},
    {id:'barrel',name:'柱',position:[-6,0,-2.9],body:{kind:'shape',shape:'cylinder',width:.8,depth:.8,height:2}}])
  const p=s.propose(planFrontages(compile(s.world),['a','b']))
  const after=compile(p.world)
  const a=verify(after,'a')
  assert.ok(Math.abs(a.streetPoint[0]+6)>.4)
  verify(after,'b')
  assert.deepEqual([...p.diff.modified].sort(),['a','b'])
})

test('复测工作台街景，报告每栋实际生成的门前路',()=>{
  const fixture=JSON.parse(readFileSync(process.env.FRONTAGE_EXAMPLE??new URL('./player-example.json',import.meta.url),'utf8'))
  const s=scene([],fixture.ops),before=compile(s.world)
  const ids=before.world.nodes.filter(n=>n.body.kind==='building').map(n=>n.id)
  const ops=planFrontages(before,ids)
  const after=ops.length?compile(s.propose(ops).world):before
  const result=ids.map(id=>{
    const b=after.byId.get(id)!, linked=after.ground.decks.some(r=>r.route.door?.building===id)
    if(linked)return verify(after,id)
    if(ops.some(o=>o.op==='replace'&&o.node.id===id)){
      const tread=doorPoint(b,'front'), host=after.ground.decks.find(r=>after.ground.deckAt(r,tread,false))
      assert.ok(host,'只开门时台阶应已接到路面')
      const at=host.curve.at(host.curve.nearest(tread).t).point,inside=horizontal(b.position)
      let feet=v3(inside,b.position[1]+landing*b.scale[1])
      for(const p of [tread,at,tread,inside])feet=walkTo(after,feet,p)
      return {id,street:host.node.id,side:'front',runM:0,roundTrip:'arrived'}
    }
    return {id,entry:b.body.kind==='building'&&b.body.entry,linked}
  })
  console.log('街景门口实测',JSON.stringify(result))
  assert.equal(new Set(result.map(v=>v.id)).size,ids.length)
})
