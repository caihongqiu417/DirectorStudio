import test from 'node:test'
import assert from 'node:assert/strict'
import {blank,buildNavigation,compile,dist,doorPoint,horizontal,rotate,Session,worldXZ,
  type Compiled,type NewNode,type XZ} from '../sdk/index.js'
import {capture,captureIds,findNearby,miniSite,placeCard,stage} from '../sdk/minisets/index.js'

const box:NewNode={id:'box',name:'矮台',body:{kind:'shape',width:.6,depth:.6,height:.55}}
const card=capture(miniSite(new Session({...blank(),nodes:[box]}).world),[box.id],'矮台')
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b)
function passages(site:Compiled,a:XZ,b:XZ){
  const nav=buildNavigation(site,{worldId:site.world.id,markers:[{id:'a',at:a},{id:'b',at:b}],
    links:[{id:'direct',from:'a',to:'b',twoWay:true}]},{mode:'links'})
  assert.ok(nav.route('a','b'))
  assert.ok(nav.route('b','a'))
}

test('附近试放明确触发，先试原点，失败或找到备选都不碰宿主提案和历史',async()=>{
  const s=new Session({...blank(),nodes:[{...box,locked:true}]}),base=s.world,site=miniSite(base)
  const bad=placeCard(site,card,[0,0])
  assert.throws(()=>stage(s,bad),/一起/)
  assert.ok(!s.preview)
  const original=s.propose([{op:'sky',values:{hour:21}}])
  const result=await findNearby(site,card,[0,0],{previous:bad})
  assert.deepEqual(result.plan.ids,bad.ids)
  close(result.distance,.75)
  close(result.distance,dist([0,0],result.at))
  const repeat=await findNearby(site,card,[0,0])
  assert.deepEqual(repeat.at,result.at)
  await assert.rejects(findNearby(site,card,[0,0],{radius:.5}),/没找到/)
  assert.equal(s.world,base)
  assert.equal(s.preview,original)
  assert.equal(s.history.length,0)
  s.discard(original.id)
  const proposal=stage(s,result.plan)
  assert.equal(proposal.diff.added.length,1)
  assert.deepEqual(proposal.world.nodes[0],base.nodes[0])
  assert.deepEqual(horizontal(proposal.world.nodes[1].position),result.at)
  s.discard(proposal.id)
  const clean=await findNearby(site,card,[4,-2],{yaw:-65})
  assert.equal(clean.distance,0)
  assert.equal(clean.attempts,1)
  assert.equal(stage(s,clean.plan).world.nodes[1].rotation[1],-65)
})

test('保留门前转身空间，缩放和转向后的前后门仍能双向穿行',async()=>{
  const building:NewNode={id:'hall',name:'过厅',body:{kind:'building',entry:'through',frame:'portal',
    width:7,depth:5,porch:.45},rotation:[0,-37,0],position:[4,0,-1],scale:[1.25,1,.85]}
  const s=new Session({...blank(),nodes:[building]}),before=miniSite(s.world),n=before.byId.get('hall')!
  for(const sign of [1,-1]){
    const edge=doorPoint(n,sign===1?'front':'back'),inside=worldXZ(n,[0,1.5*sign])
    const [dx,dz]=rotate([0,.5*sign],n.rotation[1])
    const click:XZ=[edge[0]+dx,edge[1]+dz]
    passages(before,click,inside)
    const choice=await findNearby(before,card,click,{yaw:n.rotation[1]})
    assert.ok(choice.distance>0)
    const after=compile(stage(s,choice.plan).world)
    passages(after,click,inside)
    s.discard(s.preview!.id)
  }
})

test('12 米和 4096 米地图共用局部搜索，保留整条道路并确认同样的附近落点',async()=>{
  const road:NewNode={id:'track',name:'通道',body:{kind:'path',points:[[-5,0],[5,0]],width:2,use:'road'}}
  const results=[]
  for(const span of [12,4096]){
    const far=Array.from({length:span>12?1500:0},(_,i)=>({...box,id:'x'+i,position:[50+i%75,0,50+Math.floor(i/75)]}))
    const s=new Session({...blank(),terrain:{span},nodes:[road,...far]})
    const site=miniSite(s.world),r=await findNearby(site,card,[0,0])
    assert.ok(Math.abs(r.at[1])>1.3)
    assert.ok(r.attempts<=945)
    const review=stage(s,r.plan)
    assert.deepEqual(review.world.nodes.slice(0,-1),s.world.nodes)
    passages(compile(review.world),[-5,0],[5,0])
    results.push([r.at,r.distance,r.attempts])
  }
  assert.deepEqual(results[0],results[1])
})

test('可转动的多件搭配在坡地找到完整支撑，保留台面物件关系与指定朝向',async()=>{
  const src=miniSite(new Session({...blank(),nodes:[
    {id:'t',name:'桌',body:{kind:'prop',asset:'teatable'}},
    {id:'c',name:'书',body:{kind:'prop',asset:'books'},rest:'t',position:[.12,.8,.1],snap:'absolute'},
    {id:'s',name:'座',body:{kind:'prop',asset:'stool'},position:[2.25,0,.55]},
  ]}).world)
  const card=capture(src,captureIds(src,['c','s']),'书桌')
  const ridge=blank('山前',738,'foothills')
  const s=new Session({...ridge,terrain:{...ridge.terrain,form:'valley',span:144,relief:12},
    nodes:[{id:'store',name:'屋',body:{kind:'building',width:8,depth:5,entry:'front'}}]})
  const site=miniSite(s.world),click:XZ=[1,4.2]
  for(const mode of ['rigid','surface'] as const){
    const r=await findNearby(site,card,click,{mode,yaw:34})
    assert.ok(r.distance>0&&r.distance<=8)
    const edited=compile(stage(s,r.plan).world)
    const [t,c,seat]=r.plan.ids.map(id=>edited.byId.get(id)!)
    close(c.position[1]-t.position[1],.8)
    assert.equal(c.rest,t.id)
    assert.equal(t.rotation[1],34)
    if(mode==='rigid')close(t.position[1],seat.position[1])
    else for(const n of [t,seat])close(n.position[1],site.ground.floor(horizontal(n.position)))
    s.discard(s.preview!.id)
  }
})

test('保护区、水面和地图边界不作备选，错误参数和主动取消明确返回',async()=>{
  const shield:NewNode={id:'field',name:'保留区',body:{kind:'patch',mode:'protect',area:[[-2,-2],[-2,2],[2,2],[2,-2]]}}
  const s=new Session({...blank(),terrain:{span:12},nodes:[shield]}),site=miniSite(s.world)
  await assert.rejects(findNearby(site,card,[0,0],{radius:2}),/没找到/)
  const edge=await findNearby(site,card,[5.95,5.95])
  assert.ok(edge.at.every(v=>v<=5.7))
  const lake=miniSite(new Session({...blank(),terrain:{water:1}}).world)
  await assert.rejects(findNearby(lake,card,[0,0]),/没找到/)
  for(const radius of [NaN,Infinity,17,0,-2])await assert.rejects(findNearby(site,card,[0,0],{radius}),/16 米/)
  const stop=new AbortController()
  stop.abort(new Error('停止寻找'))
  await assert.rejects(findNearby(site,card,[0,0],{signal:stop.signal}),/停止寻找/)
  const second=new AbortController()
  const request=findNearby(site,card,[4,2],{signal:second.signal})
  second.abort(new Error('停止已开始的寻找'))
  await assert.rejects(request,/停止已开始/)
  assert.equal(s.revision,0)
  assert.equal(s.preview,undefined)
})
