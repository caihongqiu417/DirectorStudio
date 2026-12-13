import test from 'node:test'
import assert from 'node:assert/strict'
import {blank,Session,compile,planPattern,buildNavigation,replayWalk,
  type Compiled,type PatternPiece,type PatternInput,type XZ} from '../sdk/index.js'

// The route goal belongs to the test, never to the planner. A failed
// direct crossing says nothing about the possibility of a longer detour.
function route(site:Compiled,a:XZ,b:XZ,radius=.28,height=1.75){
  const rules={mode:'links',radius,height} as const
  const graph=buildNavigation(site,{worldId:site.world.id,markers:[{id:'a',at:a},{id:'b',at:b}],
    links:[{id:'cross',from:'a',to:'b',twoWay:true}]},rules)
  const trip=graph.route('a','b'),back=graph.route('b','a')
  assert.equal(!!trip,!!back)
  for(const t of [trip,back])if(t)assert.ok(replayWalk(site,t,rules).maxError!<.001)
  return trip
}
const post:PatternPiece={name:'界桩',body:{kind:'shape',shape:'box',width:1,depth:1,height:2.5}}
const line=(points:XZ[],count:number,pieces=[post]):PatternInput=>({
  pieces,count,facing:'fixed',stroke:{tool:'line',points,radius:.1},
})
const start=()=>new Session(blank('通行对照',347,'site'))
function stage(s:Session,input:PatternInput){
  const site=compile(s.world),preview=s.propose(planPattern(site,input).ops)
  assert.equal(site.world,s.world)
  return compile(s.approve(preview.id))
}

test('多人对线 · 两路等长，单独挪一根桩影响一路，放弃和确认撤销均可还原',()=>{
  for(const scale of [.75,1.6]){
    const s=start(),r=12*scale,z=6*scale
    for(const edge of [-1,-.5,.5,1])stage(s,{...line([[-r,r*edge],[r,r*edge]],9),scale})
    const lane=(site:Compiled,side:number)=>route(site,[-r,z*side],[r,z*side])
    const site=compile(s.world)
    // Centres are half way between the paired rows.
    const a=lane(site,1.5),b=lane(site,-1.5)
    assert.ok(a&&b&&Math.abs(a.length-b.length)<1e-6)
    const selected=s.world.nodes[4]
    const change=()=>s.propose([{op:'replace',node:{...selected,position:[0,0,-1.5*z]}}])
    const draft=change()
    assert.deepEqual(draft.diff.modified,[selected.id])
    assert.ok(!lane(compile(draft.world),-1.5)&&lane(compile(draft.world),1.5))
    s.discard(draft.id)
    assert.equal(s.world,site.world)
    const blocked=compile(s.approve(change().id))
    assert.ok(!lane(blocked,-1.5)&&lane(blocked,1.5))
    assert.ok(lane(compile(s.approve(s.undo().id)),-1.5))
  }
})

test('方格和六角策略 · 相邻资源点之间能穿过，沿原圈加密后则要绕行',()=>{
  for(const sides of [4,6])for(const sign of [1,-1])for(const scale of [1,2]){
    const cx=sign*11,cz=-13,phase=.42
    const radial=(i:number,r:number):XZ=>[cx+scale*r*Math.cos(phase+sign*2*Math.PI*i/sides),
      cz+scale*r*Math.sin(phase+sign*2*Math.PI*i/sides)]
    const s=start()
    const shape:PatternInput={pieces:[post],count:sides,scale,facing:'inward',
      stroke:{tool:'loop',radius:.2,points:Array.from({length:sides},(_,i)=>radial(i,5))}}
    const preview=(count:number)=>s.propose(planPattern(compile(s.world),{...shape,count}).ops)
    const wide=preview(sides),dense=preview(2*sides)
    for(let i=0;i<sides;i++){
      const edge=radial(i+.5,8)
      assert.ok(route(compile(wide.world),[cx,cz],edge))
      assert.ok(!route(compile(dense.world),[cx,cz],edge))
    }
    assert.throws(()=>s.approve(wide.id))
    assert.equal(s.world.nodes.length,0)
    assert.equal(s.approve(dense.id).nodes.length,sides*2)
  }
})

test('室内走廊和竞速检查点 · 同一排梁柱，脚下能过还要量净宽与头顶',()=>{
  const s=start()
  for(const z of [-1.1,1.1])stage(s,line([[-8,z],[8,z]],5))
  const beam:PatternPiece={name:'横梁',body:{kind:'shape',shape:'box',width:.6,height:.4,depth:3.2},lift:2.2}
  const site=stage(s,line([[-8,0],[8,0]],5,[beam]))
  const cross=(r:number,h:number)=>route(site,[-10,0],[10,0],r,h)
  const small=cross(.28,1.8)
  assert.ok(small)
  assert.ok(!cross(.28,2.5))
  assert.ok(!cross(.8,1.8))
  assert.ok(small.minHeadroom!==null&&Math.abs(small.minHeadroom-2.2)<.01)
})

test('网游聚落 · 两侧摊屋与灯面向街心，换比例后街道仍通行',()=>{
  for(const scale of [.7,1.2]){
    const s=start()
    for(const side of [-1,1]){
      const z=6*side*scale
      const row=line([[-18*scale,z],[18*scale,z]],7,[
        {name:'铺面',body:{kind:'building',width:5,depth:4}},
        {name:'灯光',body:{kind:'light'},lift:3}])
      const site=stage(s,{...row,scale,facing:side>0?'left':'right'})
      for(const n of site.objects.slice(-7))assert.ok(side*Math.cos(n.rotation[1]*Math.PI/180)<-.99)
    }
    const loaded=compile(new Session(JSON.parse(JSON.stringify(s.world))).world)
    assert.equal(loaded.objects.length,14)
    assert.ok(route(loaded,[-20*scale,0],[20*scale,0]))
  }
})
