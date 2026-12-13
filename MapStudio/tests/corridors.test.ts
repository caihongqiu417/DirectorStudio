import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Session,blank,compile,interpret,task,buildNavigation,suggest,walk,type Action} from '../sdk/index.js'

test('walking leaves the whole avatar inside the boundary, including turns and off-map starts',()=>{
  for(const span of [24,120])for(const r of [.28,.7,1]){
    const world=blank()
    const site=compile({...world,terrain:{...world.terrain,form:'plane',span}}),half=span/2
    const [x,,z]=walk(site,[half-2,0,-half+2],4,-4,r)
    assert.ok(Math.abs(x-half+r)<1e-8&&Math.abs(z+half-r)<1e-8)
    const [u,,v]=walk(site,[half+1,0,0],-.12,.1,r)
    assert.ok(Math.abs(u-half-.88)<1e-8&&Math.abs(v-.1)<1e-8)
  }
})

test('text planner gets a second attempt for an off-map entrance, without snapping literal SDK input',async()=>{
  const site=compile(blank())
  let tries=0
  const plan=await suggest(async({messages})=>{
    if(tries)assert.match(String(messages.at(-1)?.content),/路面伸出/)
    return {model:'test',plan:{summary:'路',actions:[{action:'land',span:52},{action:'path',name:'路',use:'road',width:6,
      points:tries++?['西','东']:[[2,50],[98,50]]}]}}
  },site,{selection:{ids:[]}},'从西向东',[],new AbortController().signal)
  assert.equal(tries,2)
  assert.equal(plan.ops.length,2)
})

function draft(span:number,actions:Action[]){
  const world=blank()
  const session=new Session({...world,terrain:{...world.terrain,span}})
  const ops=interpret(compile(session.world),{summary:'布局',actions})
  const proposal=session.propose(ops,'布局')
  assert.equal(session.world.nodes.length,0)
  const site=compile(proposal.world)
  session.discard(proposal.id)
  return site
}

test('compass directions turn into positions at any scale, with room for a full road',()=>{
  for(const span of [24,73,320]){
    const site=draft(span,[{action:'path',name:'路',use:'road',points:['南','北'],width:4},
      {action:'place',asset:'pine',at:'西北',name:'树'}])
    const line=site.ground.decks[0].curve
    assert.deepEqual(line.at(0).point,[0,span/2-2])
    assert.deepEqual(line.at(1).point,[0,-span/2+2])
    const tree=site.objects.find(o=>o.name==='树')!
    assert.ok(tree.position[0]<0&&tree.position[2]<0)
  }
})
test('shared start and end survive bends, reversal, changes of scale and road width',()=>{
  for(const [from,to] of [['东北','西南'],['西南','东北']] as const)
    for(const [span,width] of [[30,2],[160,7],[427,12]]){
      const site=draft(span,[{action:'connections',from,to,via:['西北','中心','东南'],width,name:'路'}])
      const routes=site.ground.decks
      assert.equal(routes.length,3)
      assert.equal(new Set(routes.map(r=>r.node.id)).size,3)
      for(const r of routes){
        for(const t of [0,1])assert.deepEqual(r.curve.at(t).point,routes[0].curve.at(t).point)
        for(const [x,z] of r.curve.points)assert.ok(Math.max(Math.abs(x),Math.abs(z))<=span/2-width/2+1e-6)
      }
      const graph=buildNavigation(site,{worldId:site.world.id,markers:[{id:'a',path:routes[0].node.id,t:0},{id:'b',path:routes[0].node.id,t:1}]},{mode:'paths'})
      assert.ok(graph.route('a','b')&&graph.route('b','a'))
    }
})
test('even spacing respects count and axis, and overfull roads fail before preview',()=>{
  for(const axis of ['南北','东西'] as const)for(const count of [2,3,4,7]){
    const line={name:'路',axis,count,width:5,action:'parallel'} as const
    const site=draft(140,[line]),k=axis==='南北'?0:1
    const centres=site.ground.decks.map(r=>r.curve.at(.5).point[k])
    assert.equal(centres.length,count)
    for(let i=0;i<count;i++)assert.ok(Math.abs(centres[i]+centres[count-1-i])<1e-8)
    assert.throws(()=>draft(140,[{...line,spacing:4}]),/放下/)
  }
})
test('numeric endpoints stay literal and the generator cannot double a road back on itself',()=>{
  const line:Action={name:'路',action:'path',use:'road',points:[[50,0],[50,100]],width:4}
  const site=draft(64,[line])
  const curve=site.ground.decks[0].curve
  assert.deepEqual(curve.at(0).point,[0,-32])
  assert.deepEqual(curve.at(1).point,[0,32])
  assert.throws(()=>draft(64,[line,{...line,points:[[50,100],[50,0]]}]),/重合/)
  assert.throws(()=>draft(64,[{...line,points:['中心','东','西']}]),/折返/)
  assert.throws(()=>draft(64,[{...line,points:[[170,0],[0,50]]}]))
})
test('selected building grammar omits unrelated light and scatter attributes',()=>{
  const s=new Session({...blank(),nodes:[{id:'x',name:'厅',body:{kind:'building'}}]})
  const edit=task(compile(s.world),{selection:{ids:['x']},scope:'selected'},'换屋顶')
  const p=(edit.schema.properties as any).actions.items.oneOf[0].properties
  assert.ok(p.roof&&p.floors&&p.width&&!p.density&&!p.power&&!p.asset&&!p.height)
})
