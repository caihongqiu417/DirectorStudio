import test from 'node:test'
import assert from 'node:assert/strict'
import {Session,blank,compile,rect,buildNavigation,replayWalk,type Op,type Terrain,type XZ} from '../../sdk/index.js'
import {proposeTerrainRoutes} from '../../sdk/landform/index.js'

function scene(ops:Op[]){
  const session=new Session(blank())
  if(ops.length)session.approve(session.propose(ops,'布置实测地形').id)
  return session
}
const terrain=(form:Terrain['form'],span=96,relief=8):Op=>({op:'terrain',values:{form,span,relief}})
const river:Op={op:'insert',node:{id:'water',name:'溪流',locked:true,
  body:{kind:'path',use:'river',width:4,points:[[0,-40],[0,40]]}}}

test('空工程可选路线，放弃、同 ID 改线、撤销、重做与旧预览失效',()=>{
  const s=scene([terrain('hills')]),base=s.world
  const area=rect([0,-10],77,50)
  const plan=proposeTerrainRoutes(compile(base),{stroke:[[-28,-8],[-10,-16],[24,-8]],selection:area,preference:'gentle'},{maxGrade:.15})
  assert.ok(plan.candidates.length>=2)
  for(const label of ['路最短','坡最缓','动土最少'])assert.ok(plan.candidates.some(r=>r.badges.includes(label)))
  const r=plan.candidates.find(r=>r.kind==='switchback')!
  assert.ok(r.earth.areaM2>0&&r.earth.cutM3+r.earth.fillM3>0)
  const drop=s.propose(r.ops)
  s.discard(drop.id)
  assert.equal(s.world,base)
  const world=s.approve(s.propose(r.ops).id)
  assert.throws(()=>s.approve(drop.id))
  const next=proposeTerrainRoutes(compile(world),{replaceId:r.roadId,stroke:[[-28,-8],[0,-21],[24,-8]],selection:area},{allowBridge:false})
  assert.ok(next.candidates.length)
  const change=s.propose(next.candidates[0].ops)
  assert.deepEqual(change.diff.modified,[r.roadId])
  assert.equal(change.diff.added.length,0)
  const newWorld=s.approve(change.id)
  const after=compile(newWorld)
  for(let i=-48;i<=48;i++)for(const z of [-36,16,31])
    assert.equal(after.ground.height([i,z]),after.ground.raw(i,z))
  assert.deepEqual(s.approve(s.undo().id),world)
  assert.deepEqual(s.approve(s.redo().id),newWorld)
  const tooSmall=proposeTerrainRoutes(after,{replaceId:r.roadId,stroke:[[0,0],[2,0]],selection:rect([0,0],12)})
  assert.equal(tooSmall.candidates.length,0)
  assert.ok(tooSmall.issues.some(i=>i.reason==='scope'))
})
test('跨河不动河床，禁止架桥只给另行预览，不放宽原条件',()=>{
  const s=scene([river]),site=compile(s.world),stroke:XZ[]=[[-18,0],[18,0]]
  const detour=proposeTerrainRoutes(site,{stroke},{allowBridge:false})
  assert.ok(detour.candidates.some(r=>r.points.some(p=>Math.abs(p[2])>42)))
  const plan=proposeTerrainRoutes(site,{stroke,selection:rect([0,0],52)},{allowBridge:false})
  assert.equal(plan.candidates.length,0)
  assert.ok(plan.issues.some(i=>i.reason==='river'&&i.blocker==='water'))
  const change=plan.adjustments.find(r=>r.constraints.allowBridge)!
  assert.equal(change.preview.kind,'bridge')
  assert.equal(s.preview,undefined)
  const preview=s.propose(change.preview.ops),after=compile(preview.world)
  for(let z=-35;z<=35;z++)for(const x of [-2,0,2])assert.equal(site.ground.height([x,z]),after.ground.height([x,z]))
  assert.equal(change.preview.earth.areaM2,0)
  assert.ok(change.preview.reverseErrorM<1e-6)
  s.discard(preview.id)
  const bank=proposeTerrainRoutes(site,{stroke:[[-4,-20],[-4,20]]},{maxDeviationM:0})
  assert.ok(bank.candidates.some(r=>r.kind==='follow'))
  assert.ok(bank.issues.some(r=>r.reason==='river'&&r.kind==='grade'))
})
test('双层与桥墩，低梁既要测头顶也要查宽度',()=>{
  for(const [x,h,why] of [[-2.75,2,'pass'],[.41,2,'pier'],[-2.75,.9,'beam']] as const){
    const s=scene([{op:'insert',node:{id:'upper',name:'上层',position:[0,h,0],
      body:{kind:'path',use:'bridge',width:3.2,points:[[-11,0],[11,0]]}}}])
    const site=compile(s.world)
    const plan=proposeTerrainRoutes(site,{stroke:[[x,0,-10],[x,0,0],[x,0,10]],width:1.5},{maxDeviationM:0,allowBridge:false})
    if(why==='pass'){
      const r=plan.candidates[0]
      assert.ok(r.headroomM!>2.6&&r.headroomM!<2.8)
      assert.ok(r.points.every(p=>p[1]===.055))
      const next=compile(s.propose(r.ops).world)
      // The existing high bridge has no abutments. Spawn on the deck for
      // the upper traversal, never jump to it from the lane below.
      const top=buildNavigation(next,{worldId:next.world.id,markers:[
        {id:'a',path:'upper',t:0},{id:'b',path:'upper',t:1}]}).route('a','b')!
      assert.ok(replayWalk(next,top).maxError!<1e-6)
      assert.ok(top.points.every(p=>p[1]>2))
    }else{
      assert.equal(plan.candidates.length,0)
      assert.ok(plan.issues.some(r=>r.reason===why&&r.at))
    }
  }
})
test('保留已锁定的物件、入口、保护区和窄选区，拒绝跨层落笔',()=>{
  const s=scene([{op:'insert',node:{id:'hall',name:'门厅',position:[0,0,0],locked:true,
    body:{kind:'building',frame:'portal',entry:'through'}}}])
  const start=compile(s.world)
  const direct=proposeTerrainRoutes(start,{stroke:[[-14,4.36],[14,4.36]]},{maxDeviationM:0})
  assert.equal(direct.candidates.length,0)
  assert.ok(direct.issues.some(i=>i.reason==='door'))
  const across=proposeTerrainRoutes(start,{stroke:[[-12,1],[12,1]]},{maxDeviationM:0,allowBridge:false})
  assert.ok(across.issues.some(i=>i.blocker==='hall'))
  assert.equal(across.candidates.length,0)
  const thin=proposeTerrainRoutes(start,{stroke:[[-14,10],[14,10]],selection:rect([0,10],48)},{avoid:[rect([0,10],.005,80)]})
  assert.equal(thin.candidates.length,0)
  const narrow=proposeTerrainRoutes(start,{stroke:[[-14,10],[14,10]],selection:rect([0,10],40,1)})
  assert.equal(narrow.candidates.length,0)
  assert.equal(narrow.adjustments[0].intent.width,1)
  const floating=proposeTerrainRoutes(start,{stroke:[[-14,6,10],[14,6,10]]})
  assert.equal(floating.candidates.length,0)
  assert.ok(floating.issues.some(i=>i.reason==='layer'))
})
test('零偏离保留小弯，移走原路基也要保护已有锁区',()=>{
  const stroke:XZ[]=[[-14,1],[0,1.08],[14,1]]
  const plan=proposeTerrainRoutes(compile(blank()),{stroke},{maxDeviationM:0,allowBridge:false})
  assert.ok(plan.candidates.some(r=>r.kind==='follow'&&r.deviationM<1e-6))
  const old=scene([
    {op:'insert',node:{id:'road',name:'整平路',body:{kind:'path',width:2,gradeLimit:.1,points:[[-14,0],[14,0]]}}},
    {op:'insert',node:{id:'area',name:'现状',locked:true,body:{kind:'patch',mode:'paint',area:rect([0,2],2)}}}
  ])
  const result=proposeTerrainRoutes(compile(old.world),{replaceId:'road',stroke:[[-14,12],[14,12]]},{maxDeviationM:0})
  assert.equal(result.candidates.length,0)
  assert.ok(result.issues.some(i=>i.reason==='protected'&&i.blocker==='area'))
})
test('笔迹和挖填约束同时生效，最小单项建议与实际距离一致',()=>{
  const s=scene([]),site=compile(s.world)
  const a=proposeTerrainRoutes(site,{stroke:[[0,-10],[0,12]]},{maxLengthM:18,maxEarthM3:0,maxAreaM2:0})
  assert.equal(a.candidates.length,0)
  const tweak=a.adjustments.find(r=>r.constraints.maxLengthM)!
  assert.ok(Math.abs(tweak.preview.lengthM-22)<1e-6)
  assert.ok(Math.abs(tweak.constraints.maxLengthM!-22)<.011)
  assert.equal(s.world.nodes.length,0)
})

test('短直坡改成真折返，2% 仍拒绝，单独验证 3% 最小备选及原 5% 上限',()=>{
  const s=scene([{op:'insert',node:{id:'terrace',name:'高台',body:{
    kind:'patch',mode:'raise',amount:7,fade:16,area:rect([31,0],34,85)}}}])
  const site=compile(s.world),stroke:XZ[]=[[-22,0],[30,0]]
  const gentle=proposeTerrainRoutes(site,{stroke,width:2.2,preference:'gentle'},{maxGrade:.11,allowBridge:false})
  const r=gentle.candidates[0]
  assert.ok(r.points.some(([x],i)=>i>0&&x<r.points[i-1][0]-.01))
  assert.ok(r.lengthM>7/.11&&r.maxGrade<=.11+1e-6)
  const strict=proposeTerrainRoutes(site,{stroke,width:2.2},{maxGrade:.02,allowBridge:false})
  assert.equal(strict.candidates.length,0)
  const change=strict.adjustments[0]
  assert.deepEqual(change.constraints,{maxGrade:.03})
  assert.ok(change.preview.maxGrade>.02&&change.preview.maxGrade<=.03+1e-6)
  assert.equal(change.preview.kind,'switchback')
  assert.equal(s.preview,undefined)
  const proposal=s.propose(strict.adjustments[0].preview.ops)
  const road=compile(proposal.world).ground.roads.get(change.preview.roadId)!
  assert.equal(road.route.gradeLimit,.03)
  assert.ok(road.curve.length>=7/.03)
  s.discard(proposal.id)
  const original=proposeTerrainRoutes(site,{stroke,width:2.2},{maxGrade:.05,allowBridge:false})
  assert.ok(original.candidates.some(r=>r.kind==='switchback'))
  assert.ok(original.candidates.every(r=>r.maxGrade<=.05+1e-6))
  assert.equal(s.world,site.world)
})
