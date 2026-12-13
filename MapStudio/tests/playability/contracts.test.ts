import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, compile, rect, Session, type XZ } from '../../sdk/index.js'
import { evaluatePlaySpace, suggestRepair, type PlayRules } from '../../sdk/playability/index.js'
import { restoreProbe, twoPoints } from '../../app/playability/probe.js'
import { box, jump } from '../navigation-cases.js'

const setup=()=>{
  const s=new Session(blank('通道检查',36,'space'))
  const p=s.propose([{op:'insert',node:box('block',[0,0],1,1)}])
  return compile(s.approve(p.id))
}
const options={radius:.28,spacing:1,maxRelative:.1,margin:6}
const pins:[XZ,XZ]=[[-4,0],[4,0]]
test('沿街测量只走路网，重开不切回方格，旧记录仍按方格走',()=>{
  const s=new Session(blank())
  const paths={...options,alongRoads:true}
  const preview=s.propose([{op:'insert',node:{id:'road',name:'三面巷道',body:{kind:'path',use:'road',
    points:[[-4,0],[-4,4],[4,4],[4,0]],curve:0,width:1.6}}}])
  const site=compile(preview.world)
  const saved={rules:twoPoints(site.world,pins,paths),options:paths}
  const restored=restoreProbe(site.world,JSON.parse(JSON.stringify(saved)))
  const streets=twoPoints(site.world,restored.pins,restored.options)
  const along=evaluatePlaySpace(site,streets).routes[0]
  assert.equal(streets.traversal?.mode,'paths')
  assert.ok(along.journey&&Math.abs(along.journey.length-16)<1e-9)
  assert.ok(along.walk?.endError!=null&&along.walk.endError<1e-9)
  assert.throws(()=>restoreProbe(site.world,{...saved,options}))
  const old=restoreProbe(site.world,{rules:twoPoints(site.world,pins,options),options})
  const grid=twoPoints(site.world,old.pins,old.options)
  assert.equal(grid.traversal?.mode,'square')
  assert.ok(evaluatePlaySpace(site,grid).routes[0].journey!.length<along.journey!.length)
  s.discard(preview.id)
  assert.equal(s.world.nodes.length,0)
})
test('原位测目标净空，墙内不能以零距离蒙混过关，禁区与地图边缘一致',()=>{
  const site=setup()
  const rules:PlayRules={
    data:{worldId:'space',regions:[{id:'yard',area:rect([0,0],10)},{id:'no',area:rect([9,9],2)}],
      markers:[{id:'inside',at:[0,0]},{id:'edge',at:[59.9,0]},{id:'near',at:[1,0]},
        {id:'ban',at:[8,9]},{id:'outer',at:[6,0]}]},
    routes:[],traversal:{mode:'links',blockedRegions:['no']},
    goals:[{id:'wall',marker:'inside'},{id:'boundary',marker:'edge'},{id:'narrow',marker:'near',minWidth:1.2},
      {id:'clear',marker:'near',region:'yard',minWidth:1},{id:'forbidden',marker:'ban'},{id:'outside',marker:'outer',region:'yard'}],
  }
  const {goals,ok}=evaluatePlaySpace(site,rules)
  assert.equal(ok,false)
  assert.deepEqual(goals.map(g=>g.ok),[false,false,false,true,false,false])
  assert.deepEqual(goals.map(g=>g.failure?.reason),['obstacle','boundary',undefined,undefined,'region',undefined])
  assert.equal(goals[3].width,1)
})
test('一个补救位置堵目标就换侧，两侧都堵不提案',()=>{
  const site=setup(),rules=twoPoints(site.world,pins,options)
  rules.data.markers!.push({id:'u',at:[0,1]},{id:'v',at:[0,-1]})
  rules.goals=[{id:'first',marker:'u'}]
  assert.equal(suggestRepair(site,rules,'AB','block').length,1)
  rules.goals.push({id:'second',marker:'v'})
  assert.deepEqual(suggestRepair(site,rules,'AB','block'),[])
})
test('通路与直线命中独立判定，反向也标出同一阻挡，不误选旁边格子的拒绝',()=>{
  const site=setup(),rules=twoPoints(site.world,pins,options)
  const state=evaluatePlaySpace(site,rules)
  assert.deepEqual(state.directImpacts,[{blocker:'block',routeIds:['AB','BA']}])
  assert.ok(state.routes[0].journey)
  assert.equal(state.routes[0].directWalk,null)
  assert.ok(state.routes[0].directFailure!.at[0]<0&&state.routes[1].directFailure!.at[0]>0)
  const r=twoPoints(site.world,[[-4,2],[4,2]],options)
  assert.deepEqual(evaluatePlaySpace(site,r).directImpacts,[])
})
test('背侧检查限制整段接近过程，不能穿过目标再回头',()=>{
  const site=setup()
  const r=twoPoints(site.world,[[-4,2],[4,2]],options)
  r.traversal={mode:'links'}
  r.data.links=[{id:'straight',from:'A',to:'B',twoWay:true}]
  assert.equal(evaluatePlaySpace(site,r).routes[0].flank,null)
  r.routes[0].rear={radius:2,facing:[1,0]}
  assert.equal(evaluatePlaySpace(site,r).routes[0].flank?.length,8)
  r.routes[0].rear={radius:2,facing:[0,0]}
  assert.throws(()=>evaluatePlaySpace(site,r),/朝向/)
})
test('关闭连接后直线测量不会悄悄接通主图，跨越不能冒充步行',()=>{
  const s=jump(),site=compile(s.world)
  const r:PlayRules={data:s.data,traversal:s.rules,routes:[{id:'out',from:'left',to:'right'}]}
  assert.ok(evaluatePlaySpace(site,r).routes[0].walk?.skipped)
  r.traversal={...s.rules,closedLinks:['leap']}
  assert.equal(evaluatePlaySpace(site,r).routes[0].journey,null)
})
test('复测读取同一世界的规则并重新计算，拒绝外来世界、错误标记和未知阈值',()=>{
  const site=setup(),rules=twoPoints(site.world,pins,options)
  const data={rules,options,report:{ok:true}}
  const restored=restoreProbe(site.world,data)
  assert.equal(evaluatePlaySpace(site,twoPoints(site.world,restored.pins,restored.options)).ok,false)
  assert.throws(()=>restoreProbe(blank(),data),/另一个工程/)
  assert.throws(()=>evaluatePlaySpace(site,{...rules,routes:[...rules.routes,rules.routes[0]]}),/不同编号/)
  assert.throws(()=>evaluatePlaySpace(site,{...rules,routes:[{id:'a',from:'A',to:'missing'}]}),/未知标记/)
  assert.throws(()=>evaluatePlaySpace(site,{...rules,routes:[{...rules.routes[0],maxCost:-1}]}))
  assert.throws(()=>restoreProbe(site.world,{...data,options:{...options,spacing:2}}))
})
