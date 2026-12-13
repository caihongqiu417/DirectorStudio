/** Run from MapStudio with node --import tsx --test tests/playability/matrix.test.ts.
 * Set PLAY_REVIEW to a fresh review folder to also export the confirmed works. */
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cpus } from 'node:os'
import { strToU8, zipSync } from 'fflate'
import { compile, walk, type NewNode, type Op, type XZ } from '../../sdk/index.js'
import { evaluatePlaySpace, type PlayRules } from '../../sdk/playability/index.js'
import { banks, box, hall, lanes, speedway, strategy, upland, variant, vault, type Scenario } from '../navigation-cases.js'

const dir=process.env.PLAY_REVIEW && join(process.env.PLAY_REVIEW,'matrix')
const summary:unknown[]=[]
const near=(a:number|null,b:number,tol=1e-6)=>assert.ok(a!==null && Math.abs(a-b)<tol,a+' ≠ '+b)
const json=(file:string,value:unknown)=>writeFileSync(file,JSON.stringify(value,null,2)+'\n')
const both=([from,to]:Scenario['query'])=>[{id:'out',from,to},{id:'back',from:to,to:from}]

// Navigation markers on roads retain arc fractions. Scale X/Z only, including
// local geometry, terrain extent, grid bounds and spacing, but keep body size.
function scale(s:Scenario,k:number):Scenario{
  const point=([x,z]:XZ):XZ=>[x*k,z*k]
  const ops:Op[]=[{op:'terrain',values:{span:s.world.terrain.span*k}}]
  for(const n of s.world.nodes)ops.push({op:'replace',node:{...n,
    position:[n.position[0]*k,n.position[1],n.position[2]*k],scale:[n.scale[0]*k,n.scale[1],n.scale[2]*k]}})
  const {window,spacing}=s.rules
  return {...variant(s,ops),data:{...s.data,
    markers:s.data.markers?.map(m=>'at' in m?{...m,at:point(m.at)}:m),
    regions:s.data.regions?.map(r=>({...r,area:r.area.map(point)}))},
    rules:{...s.rules,spacing:spacing && spacing*k,window:window && [point(window[0]),point(window[1])]}}
}

// Always record walk separately. A missed rule (e.g. too long) can still
// describe a passable route. A missing journey has no playback measurement.
function measure(name:string,s:Scenario,expected:boolean,checks:Partial<PlayRules>={},independent?:unknown){
  const rules:PlayRules={data:s.data,traversal:s.rules,routes:both(s.query),...checks}
  const site=compile(s.world),t=performance.now()
  const report=evaluatePlaySpace(site,rules)
  const ms=performance.now()-t
  const routes=report.routes.map(({id,from,to,ok,issues,journey,walk,sight,directFailure,flank,flankWalk,extraCost})=>{
    if(journey){
      assert.ok(walk && walk.maxError!==undefined && walk.maxError<.03,name+' 步行偏差')
      near(walk.endError!,0)
    }else assert.equal(walk,null)
    return {id,from,to,ok,issues,reachable:!!journey,length:journey?.length??null,
      minWidth:journey?.minWidth??null,minHeadroom:journey?.minHeadroom??null,cost:journey?.cost??null,
      detour:journey?.detour??null,maxSlope:journey?.maxSlope??null,walk,sight,directFailure,
      flankLength:flank?.length??null,extraCost,flankWalk}
  })
  summary.push({name,expected,ok:report.ok,ms,routes,zones:report.zones,resources:report.resources,independent})
  if(dir){
    const folder=join(dir,name)
    mkdirSync(folder,{recursive:true})
    json(join(folder,'world.json'),s.world)
    json(join(folder,'rules.json'),rules)
    json(join(folder,'result.json'),{expected,ms,report,independent})
    const world=strToU8(JSON.stringify(s.world))
    writeFileSync(join(folder,name+'.zaojing'),zipSync({'world.json':world},{level:3}))
  }
  assert.equal(report.ok,expected,name)
  return report
}

after(()=>{
  if(dir && summary.length)json(join(dir,'summary.json'),{
    node:process.version,cpu:cpus()[0]?.model,recorded:new Date().toISOString(),
    units:'m, degrees, ms. Cost is weighted distance. Relative errors are ratios.',
    cases:summary,
  })
})

test('聚落到野外 · 换入口、转向、放大、封近桥再封远桥',()=>{
  const base=banks()
  const inspect=(name:string,s:Scenario,ok:boolean,probe=false)=>{
    // One straight 48 m command, without feeding any graph sample to walk.
    const feet=probe?walk(compile(s.world),[-24,.055,0],48,0):null
    if(feet)ok?near(feet[0],24):assert.ok(feet[0]<0)
    return measure(name,s,ok,{routes:both(s.query).map(r=>({...r,maxDetour:1.3,minWidth:3}))},
      feet && {from:[-24,.055,0],dx:48,dz:0,feet}).routes[0].journey
  }
  const normal=inspect('market',base,true,true)!
  near(normal.minWidth,4)
  near(inspect('market-rotated-2x',banks(2,37),true)!.minWidth,8)
  const entrance={...base,data:{...base.data,markers:base.data.markers!.map(m=>m.id==='shop'&&'path' in m?{...m,t:.75}:m)}}
  near(inspect('market-side',entrance,true)!.length,normal.length-6)
  const jam=variant(base,[{op:'insert',node:box('works',[0,0],2,6,0,4)}])
  const detour=inspect('market-jam',jam,false,true)!
  near(detour.length-normal.length,24)
  near(detour.minWidth,2)
  assert.equal(inspect('market-cut',variant(jam,[{op:'insert',node:box('works2',[0,12],2,6,0,4)}]),false,true),null)
})

test('野外 · 独立修改坡度上限，不改地形或路线',()=>{
  const s=upland()
  const trip=measure('ridge',s,true).routes[0].journey!
  assert.ok(trip.length>1200 && trip.maxSlope>3)
  assert.equal(measure('ridge-limit',s,false,{traversal:{...s.rules,slope:3}}).routes[0].journey,null)
})

test('三路和野区 · 旋转障碍与同一资源箱的左右移位分别复测',()=>{
  const chest=(x:number):NewNode=>({id:'supply',name:'补给箱',position:[x-1,0,-7],
    body:{kind:'prop',asset:'chest',height:.4,solid:true}})
  const initial=variant(lanes(),[{op:'insert',node:chest(0)}])
  const data={...initial.data,markers:initial.data.markers!.map(m=>m.id==='camp'?
    {id:m.id,object:'supply',offset:[1,0] as XZ,tags:m.tags}:m)}
  const s={...initial,data}
  const check=(name:string,scene:Scenario,left:number,right:number)=>{
    const report=measure(name,scene,left===right,{
      routes:['a','b'].map(from=>({id:'from_'+from,from,to:'camp'})),
      resources:[{id:'stock',left:'a',right:'b',targets:['camp'],maxRelative:.1}],
    })
    const row=report.resources[0].rows[0]
    near(row.left,left)
    near(row.right,right)
    near(row.relative,Math.abs(left-right)/((left+right)/2))
    near(report.routes[0].journey!.cost,left)
    near(report.routes[1].journey!.cost,right)
  }
  check('lanes',s,31,31)
  check('lanes-150',scale(s,1.5),46.5,46.5)
  check('lanes-jam',variant(s,[{op:'insert',node:box('works',[-6,0],1,8,0,1,22)}]),45,31)
  check('supply-west',variant(s,[{op:'replace',node:chest(-12)}]),19,43)
  check('supply-east',variant(s,[{op:'replace',node:chest(12)}]),43,19)
})

test('三路 · 封住目标背面后主路仍然可走',()=>{
  const scene=lanes()
  const routes:PlayRules['routes']=[{id:'approach',from:'a',to:'crossing',direct:true,visibility:'clear',
    rear:{radius:3,halfAngle:45}}]
  const open=measure('rear',scene,true,{routes}).routes[0]
  near(open.journey!.length,24)
  near(open.flank!.length,76)
  near(open.extraCost,52)
  near(open.flankWalk!.maxError!,0)
  const jam=variant(scene,[{op:'insert',node:box('stop',[6,0],2,2)}])
  const blocked=measure('rear-jam',jam,false,{routes}).routes[0]
  near(blocked.journey!.length,24)
  assert.deepEqual(blocked.issues,['rear'])
  assert.equal(blocked.flank,null)
})

for(const mode of ['square','hex'] as const)test(mode+' · 采石场净宽、视线、地块通行和资源预算',()=>{
  const s=strategy(mode)
  const checks:Partial<PlayRules>={
    routes:[...both(s.query).map(r=>({...r,visibility:'hidden' as const})),
      {id:'mining',from:'a',to:'clay'}],
    zones:[{id:'collect',region:'plot',from:'a',targets:['clay','ore'],minReachable:1}],
    resources:[{id:'share',left:'a',right:'b',targets:['clay'],maxRelative:.1}],
  }
  for(const k of [1,1.5]){
    const scene=k===1?s:scale(s,k)
    // Wall extends to |z|=4 k. Derive minimum open diameter from the
    // first free grid row and the barrier's half-thickness, independently.
    const row=(mode==='hex'?Math.sqrt(3):2)*k
    const z=Math.ceil((4.2*k+.28)/row)*row
    const width=2*(z-4.2*k)
    // With an odd sample count on the hex edge that straddles X=0,
    // navigation misses the exact midpoint. Compute both distances, then
    // repeat at a finer resolution whose stations include that midpoint.
    const count=Math.ceil(2*k/.28)
    const offset=mode==='hex' && count%2?k/count:0
    const sampledWidth=2*(Math.hypot(z-4*k,offset)-.2*k)
    const report=measure(mode+(k===1?'':'-150'),scene,true,checks,{row,z,width,offset,sampledWidth})
    assert.deepEqual(report.zones[0].reachable,['clay'])
    near(report.resources[0].rows[0].relative,0)
    for(const {journey,sight} of report.routes.slice(0,2)){
      assert.equal(sight?.id,'wall')
      near(journey!.length,(mode==='hex'?22:28)*k)
      near(journey!.minWidth,sampledWidth)
    }
    if(offset){
      const fine=measure(mode+'-fine',scene,true,{...checks,traversal:{...scene.rules,resolution:.125}},{width})
      near(fine.routes[0].journey!.minWidth,width)
    }
  }
  for(const jam of ['forbidden','depot']){
    const scene=jam==='depot'?variant(s,[{op:'insert',node:box('depot',[0,7],6,4)}]):
      {...s,rules:{...s.rules,blockedRegions:['plot']}}
    const report=measure(mode+'-'+jam,scene,false,checks)
    assert.deepEqual(report.zones[0].reachable,[])
    assert.equal(report.resources[0].rows[0].relative,null)
    assert.equal(report.routes[2].journey,null)
    assert.ok(report.routes[0].journey)
  }
  const taxed=measure(mode+'-cost',s,false,{...checks,traversal:{...s.rules,regionCosts:{plot:4}},
    resources:[{...checks.resources![0],maxCost:16}]})
  const trip=taxed.routes[2].journey!
  assert.ok(trip.cost>16 && trip.length<16)
  assert.equal(taxed.resources[0].ok,false)
})

test('室内解谜 · 直走碰柱，绕过开关，再关闭连接；分层台阶另测身高',()=>{
  const room=vault()
  const site=compile(room.world)
  const stop=walk(site,[-5,0,0],10,0)
  assert.ok(stop[0]<-1)
  const around=walk(site,walk(site,walk(site,[-5,0,0],0,4),10,0),0,-4)
  near(around[0],5)
  near(around[2],0)
  const routes=both(room.query).map(r=>({...r,visibility:'hidden' as const,maxCost:18.01}))
  const open=measure('vault',room,true,{routes},{stop,around}).routes[0]
  assert.equal(open.sight?.id,'column')
  near(open.journey!.length,18)
  near(measure('vault-150',scale(room,1.5),true).routes[0].journey!.length,27)
  const closed=measure('vault-closed',room,false,{routes,traversal:{mode:'links',closedLinks:['lock']}})
  assert.equal(closed.routes[0].journey,null)
  const stairs=hall()
  near(measure('hall',stairs,true).routes[0].journey!.minHeadroom,2.045)
  assert.equal(measure('hall-tall',stairs,false,{traversal:{mode:'paths',height:2.3}}).routes[0].journey,null)
})

test('竞速环线 · 依次通过四个检查点；拦截一段后不能用反向绕大圈冒充该段',()=>{
  for(const k of [1,1.5]){
    const s=k===1?speedway():scale(speedway(),k)
    const curve=compile(s.world).ground.roads.get('track')!.curve
    const stops=['a','b','c','d','a']
    const routes=stops.slice(1).map((to,i)=>({id:'lap'+i,from:stops[i],to,maxLength:curve.length*.26,minWidth:5}))
    const name=k===1?'lap':'lap-150'
    const good=measure(name,s,true,{routes}).routes
    near(good.reduce((v,r)=>v+r.journey!.length,0),curve.length)
    const blocked=variant(s,[{op:'insert',node:box('stop',curve.at(.125).point,1,1)}])
    const bad=measure(name+'-jam',blocked,false,{routes}).routes
    near(bad[0].journey!.length,curve.length*.75)
    assert.deepEqual(bad.map(r=>r.ok),[false,true,true,true])
  }
})
