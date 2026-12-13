import assert from 'node:assert/strict'
import test from 'node:test'
import {blank,horizontal,rect,rotate,Session,type NewNode,type XZ} from '../sdk/index.js'
import {miniSite,levelSet,stage as review} from '../sdk/minisets/index.js'
import {terrainGrid} from '../sdk/terrain-grid.js'
import {volume} from '../sdk/minisets/checks.js'

const group='小组 · 茶点 #set_12345678abcdefab'
const table:NewNode={id:'table',name:'桌',group,body:{kind:'prop',asset:'teatable'},rotation:[0,8,0]}
const jar:NewNode={id:'jar',name:'壶',rest:'table',position:[0,.8,0],snap:'absolute',body:{kind:'prop',asset:'jar'}}
const seat:NewNode={id:'seat',name:'凳',group,position:[1.18,.017,.03],rotation:[0,26,0],body:{kind:'prop',asset:'stool'}}
const shape:NewNode={id:'a',name:'台座',position:[.13,0,.23],body:{kind:'shape',width:.72,depth:.83,height:.3}}
function project(nodes:NewNode[],span=120,relief=2,seed=347){
  const doc=blank('走走',seed)
  return new Session({...doc,terrain:{...doc.terrain,form:'hills',span,relief},nodes})
}
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b)
const stage=(s:Session,id='a')=>{
  const p=levelSet(miniSite(s.world),[id])
  assert.equal(s.world,p.base)
  return review(s,p)
}

test('点击茶壶带齐同组的根物件，预览和放弃保留原始脚点，确认后桌面跟随、周围不动',()=>{
  const s=project([table,jar,seat,{...shape,locked:true,position:[7,0,7]}]),w=s.world
  const plan=levelSet(miniSite(w),['jar'])
  assert.deepEqual(plan.ids,['table','jar','seat'])
  assert(!s.preview)
  assert.deepEqual(plan.ops.map(o=>o.op),['insert','replace'])
  const candidate=review(s,plan)
  assert.equal(w,s.world)
  s.discard(candidate.id)
  assert.equal(w,s.world)
  assert.throws(()=>s.approve(candidate.id),/过期/)
  const applied=s.approve(stage(s,'jar').id)
  const site=miniSite(applied)
  const base=site.byId.get('table')!.position[1]
  close(site.byId.get('seat')!.position[1],base)
  close(site.byId.get('jar')!.position[1],base+.8)
  assert.deepEqual(applied.nodes.slice(0,4),w.nodes.map(n=>n.id==='seat'?{...n,position:[1.18,0,.03]}:n))
  assert.deepEqual(site.byId.get('a'),miniSite(w).byId.get('a'))
  assert.deepEqual(new Session(applied).world,applied)
  assert.deepEqual(s.approve(s.undo().id),w)
  assert.deepEqual(s.approve(s.redo().id),applied)
})

test('大小地块与不同旋转都包含整个支撑面所在的地形网格，过渡区之外仍为原高',()=>{
  for(const [span,yaw,seed] of [[21,5,122],[49,47,301],[121,111,6],[193,299,28]]){
    const s=project([{...shape,rotation:[0,yaw,0],scale:[1.4,1,.8]}],span,span/140,seed)
    const before=miniSite(s.world),after=miniSite(stage(s).world),grid=terrainGrid(span)
    const root=after.byId.get(shape.id)!,box=volume(after,root)
    const layer=after.ground.masks.at(-1)!
    assert.equal(layer.patch.mode,'level')
    assert.ok(layer.patch.fade>=grid.pitch)
    const y=layer.patch.amount
    for(const [u,v] of rect([0,0],box.half[0]*2,box.half[1]*2)){
      const [dx,dz]=rotate([u,v],yaw),p:XZ=[root.position[0]+dx,root.position[2]+dz]
      close(after.ground.height(p),y)
      const i=Math.floor(grid.index(p[0])),j=Math.floor(grid.index(p[1]))
      for(const a of [i,i+1])for(const b of [j,j+1])close(after.ground.height([grid.at(a),grid.at(b)]),y)
    }
    const origin=horizontal(root.position)
    close(after.ground.height(origin),y)
    for(const p of layer.points)close(after.ground.height(p),before.ground.height(p))
    const [a,b]=layer.points
    const mid:XZ=[(a[0]+b[0])/2,a[1]+layer.patch.fade/2]
    close(layer.weight(mid),.5)
  }
})

test('道路、台阶、河道及狭长保护带即使只碰到边缘也拒绝，远处的路线保留',()=>{
  const road:NewNode={id:'way',name:'小径',body:{kind:'path',points:[[-4,1.73],[5,1.73]],width:1.5}}
  const protectedLand:NewNode={id:'protected',name:'保留带',body:{kind:'patch',mode:'protect',
    area:rect([-.7145,0],.011,6),fade:0}}
  const foundation:NewNode={id:'b',name:'地基',position:[0,0,-5],body:{kind:'building',depth:5}}
  const pier:NewNode={id:'p',name:'站台',position:[0,0,1.6],body:{kind:'shape',walkable:true,height:.2}}
  for(const obstruction of [road,protectedLand,foundation,pier,
    {...road,body:{kind:'path' as const,use:'river' as const,width:1.3,points:[[-4,1.73],[5,1.73]] as XZ[]}}]){
    const s=project([shape,obstruction])
    assert.throws(()=>stage(s),/路线|边坡|保护|地基|台阶|站台/)
    assert.equal(s.preview,undefined)
  }
  const s=project([shape,{...road,position:[0,0,11]}])
  const before=miniSite(s.world),after=miniSite(stage(s).world)
  for(let i=0;i<=12;i++)close(before.ground.roadHeight(before.ground.roads.get('way')!,i/12),
    after.ground.roadHeight(after.ground.roads.get('way')!,i/12))
})

test('带锁、隐藏、悬挂、浸水、相隔过远或互相重叠的物件不生成危险的台面',()=>{
  assert.throws(()=>stage(project([table,{...jar,locked:true}]),'table'),/锁定/)
  for(const visible of [true,false])assert.throws(()=>stage(project([shape,
    {...seat,group:'',locked:true,visible,position:[1.2,0,0]}])),/旁边/)
  assert.throws(()=>stage(project([{...shape,snap:'absolute'}])),/地面/)
  assert.throws(()=>stage(project([{...shape,rotation:[12,0,0]}])),/地面/)
  assert.throws(()=>stage(project([{...shape,position:[0,2,0]}])),/地面/)
  assert.throws(()=>stage(project([{...shape,position:[59.5,0,0]}])),/边缘/)
  assert.throws(()=>stage(project([shape],1024)),/格子/)
  const wet=project([shape])
  wet.approve(wet.propose([{op:'terrain',values:{water:5}}]).id)
  assert.throws(()=>stage(wet),/水/)
  assert.throws(()=>stage(project([table,{...seat,position:[7,0,0]}]),'table'),/太远/)
  assert.throws(()=>stage(project([table,{...seat,position:[0,.1,0]}]),'table'),/挤在一起/)
})

test('原地已平整时只消除旧偏移，不插入多余笔迹',()=>{
  const s=project([{...shape,position:[2,.042,2]}],120,0)
  const p=stage(s)
  assert.equal(p.diff.added.length,0)
  assert.deepEqual(p.world.nodes[0].position,[2,0,2])
  s.approve(p.id)
  assert.throws(()=>stage(s),/已经平整/)
})

test('统一预览按整平后的地形校验支撑，旧计划不能覆盖另一次预览或已确认的更改',()=>{
  const s=project([shape]),plan=levelSet(miniSite(s.world),['a'])
  const pending=review(s,plan)
  assert.throws(()=>review(s,plan),/当前预览/)
  assert.equal(s.preview,pending)
  s.approve(pending.id)
  assert.throws(()=>review(s,plan),/工程已变化/)
  assert.equal(s.preview,undefined)
})
