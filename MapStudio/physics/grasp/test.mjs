import assert from 'node:assert/strict'
import test from 'node:test'
import {createSystem,sceneGrips,rigidCommands} from './index.mjs'
import {dist,world,reach} from './geometry.mjs'

const I=[0,0,0,1], p=(x=0,y=1,z=0)=>[x,y,z]
const prop={id:'prop',position:p(),rotation:I,grips:[{id:'a',position:p(-.05,0)},{id:'b',position:p(.05,0)}]}
const hand=(x,extra={})=>({palm:p(x),rotation:I,closure:.8,...extra})
const actor=(id,right,left)=>({id,joints:{},hands:{right,left}})
const first=(extra={})=>actor('A',hand(-.05,extra))
const second=(extra={})=>actor('B',null,hand(.05,extra))
function harness(config={}){
  const sys=createSystem(config)
  let tick=0
  function step(actors=[first()],bodies=[prop],events=[],fps=24){
    const frame={actors,bodies,events,tick,time:tick/fps,dt:1/fps}
    const before=structuredClone(frame)
    const out=sys.step(frame)
    assert.deepEqual(frame,before)
    tick++
    return {...out.channels.grasp,events:out.events}
  }
  return {sys,step,at:n=>tick=n}
}
function run(n,f){return Array.from({length:n},(_,i)=>f(i)).at(-1)}

test('Open palm, stationary pinch without closing or transport, and a fast brush never attach',()=>{
  const {step}=harness()
  for(let i=0;i<20;i++){
    const h={palm:p(-.05),fingers:{thumb:[p(-.04)],index:[p(-.06)]}}
    assert.equal(step([actor('A',h)]).owners.length,0)
  }
  for(let x of [-.08,-.055,-.045,-.01,.05,.06,.07]) assert.equal(step([actor('A',hand(x))]).owners.length,0)
})
test('Only a settled hand takes over, release is singular, no jump on driver change',()=>{
  const {step,sys,at}=harness()
  run(3,()=>step())
  const state=JSON.parse(JSON.stringify(sys.snapshot()))
  function pass(){
    const both=run(3,()=>step([second(),first()]))
    assert.equal(both.constraints[1].role,'support')
    assert.equal(both.owners[0].actorId,'A')
    const transfer=step([second({palm:p(.056)}),first({closure:.1})])
    assert.equal(transfer.events[0].type,'grasp.transfer')
    assert.equal(transfer.events[0].from.actorId,'A')
    assert.ok(dist(transfer.constraints[0].bodyTarget.position,prop.position)<1e-8)
    const release=step([second({intent:'release'})])
    assert.equal(release.events[0].type,'grasp.release')
    assert.deepEqual(step([second({intent:'release'})]).events,[])
    return {both,transfer,release}
  }
  const a=pass()
  sys.restore(state); at(3)
  assert.deepEqual(pass(),a)
  const mapped=rigidCommands(a.transfer.events,(id,side)=>id+'.'+side)
  assert.deepEqual(mapped.map(e=>e.type),['rigid.release','rigid.grab'])
  assert.deepEqual(mapped.map(e=>e.proxy),['A.right','B.left'])
})
test('One actor can support and change hands. One hand cannot occupy two objects',()=>{
  const {step}=harness()
  const both=actor('C',hand(-.05),hand(.05))
  const out=run(3,()=>step([both],[{...prop,id:'z'},prop]))
  assert.equal(out.owners.length,1)
  assert.equal(out.owners[0].support.length,1)
  assert.equal(out.owners[0].bodyId,'prop')
  const side=out.owners[0].side
  const changed=step([{...both,hands:{...both.hands,[side]:hand(0,{intent:'release'})}}])
  assert.equal(changed.events[0].type,'grasp.transfer')
  assert.notEqual(changed.owners[0].side,side)
})
test('Tracking grace, camera masking and failed rigid constraint are separate',()=>{
  const {step}=harness()
  run(3,()=>step([first({cameraOccluded:true})]))
  assert.equal(step([]).constraints[0].tracked,false)
  assert.equal(step([]).owners.length,1)
  assert.equal(step().owners.length,1)
  assert.equal(step([first()],[prop],[{type:'rigid.missed',body:prop.id}]).events[0].reason,'rigid')
  const another=harness()
  run(3,()=>another.step())
  assert.equal(run(3,()=>another.step([])).events[0].reason,'untracked')
})
test('A rotated solid barrier, wrong palm normal and wrong pose prevent pickup',()=>{
  const b={...prop,grips:[{...prop.grips[0],normal:p(-1,0),pose:'pinch'}]}
  const wall={id:'box',position:p(-.08),rotation:[0,.707,0,.707],halfExtents:[.05,.05,.004],graspBlocker:true}
  for(let [reason,extra,bodies] of [['blocked',{},[b,wall]],['facing',{normal:p(-1,0)},[b]],['pose',{pose:'wrap'},[b]]]){
    const {step}=harness()
    const actions=Array.from({length:20},()=>step([first({wrist:p(-.12),normal:p(1,0),intent:'grab',targetBody:b.id,...extra})],bodies))
    assert.ok(actions.every(a=>a.owners.length===0))
    assert.deepEqual(actions.flatMap(x=>x.events.map(e=>e.reason)),[reason])
  }
})
test('Deliberate miss and automatic near miss are distinct',()=>{
  const {step}=harness()
  assert.equal(step([first({intent:'miss',targetBody:'prop'})]).events[0].reason,'directed')
  const auto=harness()
  const move=(x,gap)=>actor('D',{palm:p(x),fingers:{thumb:[p(x-gap)],index:[p(x+gap)]}})
  auto.step([move(-.12,.045)])
  auto.step([move(-.08,.025)])
  auto.step([move(-.08,.015)])
  assert.equal(auto.step([move(-.13,.015)]).events[0].type,'grasp.miss')
})
test('Glove thickness, separate exposed finger, IK lengths and constraint callback',()=>{
  const grip={...prop.grips[0],fingers:{index:{position:[-.05,.02,0],normal:[-1,0,0]},thumb:{position:[-.06,0,0],normal:[-1,0,0]}}}
  const chain=[p(-.105),p(-.085,1.025),p(-.055,1.025)]
  const h=first({palm:p(-.064),glove:{palm:.004,index:.002},radii:{index:.006,thumb:.005},fingers:{index:chain}})
  const {step}=harness({solve:c=>({...c,backend:'test'})})
  const c=run(7,()=>step([h],[{...prop,grips:[grip]}])).constraints[0]
  const {index,thumb}=c.handTarget.fingers
  assert.equal(c.backend,'test')
  assert.ok(index.error<.0001)
  assert.equal(thumb.error,null)
  assert.ok(Math.abs(thumb.target[0]+.065)<1e-8)
  assert.ok(Math.abs(index.target[0]+.058)<1e-8)
  for(let i=1;i<chain.length;i++) assert.ok(Math.abs(dist(index.points[i-1],index.points[i])-dist(chain[i-1],chain[i]))<1e-8)
  assert.ok(reach(chain,p(1)).error>.9)
})
test('Joint-only fallback, wrist bend, world turn and relative rotation, q and -q',()=>{
  const {step}=harness()
  const joints={LeftForearm:p(-.2),LeftHand:p(-.05),LeftMiddleProximal:p(-.05,1.07)}
  const make=q=>({id:'C',joints,hands:{left:{closure:.9,rotation:q,forearmRotation:q}}})
  step([make(I)])
  const out=step([make([0,0,1,0])])
  assert.equal(out.wrists[0].worldTurn,Math.PI)
  assert.equal(out.wrists[0].relativeTurn,0)
  assert.equal(out.wrists[0].bend,Math.PI/2)
  assert.equal(step([make([0,0,-1,0])]).wrists[0].worldTurn,0)
})
test('At 24, 30 and 60 fps, settle time is in seconds and holding follows rotation',()=>{
  for(const fps of [24,30,60]){
    const {step}=harness()
    const out=run(1+Math.ceil(.08*fps),()=>step([first()],[prop],[],fps))
    assert.equal(out.events[0].type,'grasp.acquire')
    const c=step([first({rotation:[0,1,0,0]})],[prop],[],fps).constraints[0]
    assert.ok(dist(world(c.bodyTarget,prop.grips[0].position),p(-.05))<1e-9)
  }
})
test('Scene adapter scales local contact and skips unrelated joins',()=>{
  const anchors=[{id:'p',local:[.01,0,0],normal:[1,0,0]},{id:'x',kind:'join'}]
  const list=sceneGrips({id:'test',anchors,scale:[2,1,1]},[{kind:'handoff',body:'test',giver:{anchor:'p'}}])
  assert.deepEqual(list.map(x=>x.position),[[.02,0,0]])
})
test('Tracking loss on the support side cannot silently transfer ownership',()=>{
  const {step}=harness()
  run(3,()=>step())
  run(3,()=>step([first(),second()]))
  const out=step([first({intent:'release'}),second({tracked:false})])
  assert.equal(out.owners.length,0)
  assert.deepEqual(out.events.map(e=>e.type),['grasp.release','grasp.leave'])
})
test('Narrow pinch rejects a wide finger span, accepts a mirrored grip',()=>{
  for(const sign of [-1,1]){
    const {step}=harness()
    const side=sign===1?'left':'right'
    const b={...prop,grips:[{id:'p',position:p(.05*sign,0),pose:'pinch',side,maxAperture:.04}]}
    const make=width=>({id:'X',hands:{[side]:hand(.05*sign,{pose:'pinch',
      fingers:{thumb:[p(0)],index:[p(width)]}})}})
    assert.equal(run(4,()=>step([make(.07)],[b])).owners.length,0)
    assert.equal(run(4,()=>step([make(.02)],[b])).owners[0].side,side)
  }
})
test('Measured palm pad can roll without displacing the prop',()=>{
  const {step}=harness()
  const at=x=>first({palm:p(x),pads:{a:p(-.05)}})
  run(3,()=>step([at(-.09)]))
  const out=step([at(-.07)])
  assert.ok(dist(out.constraints[0].bodyTarget.position,prop.position)<1e-8)
  assert.ok(dist(out.constraints[0].handTarget.palm,p(-.07))<1e-8)
})
test('Config is isolated and command mode disables absolute drive',()=>{
  const config={proxyMap:{A:{right:'p1'}},grips:{prop:structuredClone(prop.grips)}}
  const {step}=harness(config)
  config.grips.prop.length=0
  config.proxyMap.A.right='other'
  const out=run(3,()=>step([first()],[{...prop,grips:undefined}]))
  assert.equal(out.events[1].proxy,'p1')
  assert.equal(out.constraints[0].bodyTarget,null)
})
test('Bad scene anchor reports diagnostics while preserving author inputs',()=>{
  const sys=createSystem()
  const out=sys.step({tick:0,dt:1/30,bodies:[{...prop,grips:undefined}],actors:[first()],
    channels:{scene:{interactions:[{kind:'handoff',body:'prop',giver:{anchor:'absent'}}]}}})
  assert.equal(out.channels.grasp.diagnostics[0].reason,'unresolvedGrip')
  assert.deepEqual(out.channels.grasp.owners,[])
})
