import test from 'node:test'
import assert from 'node:assert/strict'
import {counter,cabinet,sampleFrame} from './takes.mjs'
import {createSystem} from './index.mjs'
import {sub,length} from './math.mjs'

const block=(id,position=[0,0,0],mass=1,size=[.2,.2,.2])=>({id,mass,position,shape:{type:'box',size}})
const floor=block('floor',[0,-.05,0],0,[4,.1,4])
const frame=(tick,args={})=>({tick,time:tick/24,dt:1/24,actors:[],bodies:[],events:[],...args})
const near=(actual,expected,tol=.001)=>assert.ok(Math.abs(actual-expected)<tol,actual+' vs '+expected)
const run=(config,n,sample=frame)=>{
  const s=createSystem(config)
  try{return Array.from({length:n},(_,i)=>s.step(sample(i)))} finally{s.dispose()}
}
const play=t=>run(t.config,t.frames,i=>sampleFrame(t,i))
const find=(f,id)=>f.bodies.find(b=>b.id===id)
const rig=f=>f.channels.rigid
const freeze=x=>{
  if(x&&typeof x==='object') {
    for(const v of Object.values(x)) freeze(v)
    Object.freeze(x)
  }
  return x
}

test('Independent instances, immutable frames and JSON restore of an active grip and contacts',()=>{
  for (const make of [counter,cabinet]) {
    const t=make(), a=createSystem(freeze(t.config)), b=createSystem(t.config)
    try {
      const empty=b.snapshot()
      for(let i=0;i<32;i++) a.step(freeze(sampleFrame(t,i)))
      assert.deepEqual(b.snapshot(),empty)
      const saved=JSON.parse(JSON.stringify(a.snapshot()))
      b.restore(saved)
      for(let i=32;i<=102;i++) {
        const f=freeze(sampleFrame(t,i)), expected=a.step(f)
        assert.deepEqual(b.step(f),expected)
      }
      a.restore(saved)
      assert.equal(a.step(sampleFrame(t,32)).channels.rigid.holds.length,t.config.joints.length||1)
      assert.throws(()=>a.step(sampleFrame(t,32)),/rewind/)
      assert.throws(()=>a.restore({...saved,signature:'wrong'}),/Incompatible/)
      assert.throws(()=>a.restore({...saved,world:'AA=='}),/Corrupt/)
    } finally {a.dispose();b.dispose()}
  }
})

test('Force and stacked supports are directional and scenery ID order independent',()=>{
  for(const y of ['a','z']){
    const f=run({bodies:[{...floor,id:y},block('middle',[0,.1,0],2),block('lid',[0,.3,0],1)]},40).at(-1)
    const {supports:s}=rig(f)
    near(s.find(x=>x.body==='middle'&&x.on===y).normalLoad,29.43,.08)
    near(s.find(x=>x.body==='lid'&&x.on==='middle').normalLoad,9.81,.08)
    near(find(f,'lid').position[1],.3)
  }
})

test('A hand starts a chain, shifting one tile changes the first struck body',()=>{
  for(const offset of [0,.216]){
    const t=counter()
    t.config.bodies.find(x=>x.id==='tile0').position[2]+=offset
    const frames=play(t)
    const chain=frames.flatMap(f=>f.events.filter(e=>e.type==='rigid.contact'&&
      (e.a.startsWith('tile')||e.a==='push')&&e.b.startsWith('tile')))
    assert.equal(chain[0].b,offset?'tile1':'tile0')
    for(let i=offset?2:1;i<8;i++)assert.ok(chain.some(e=>e.a==='tile'+(i-1)&&e.b==='tile'+i))
    const end=frames.at(-1)
    assert.equal(end.bodies.filter(x=>x.id.startsWith('tile')&&Math.abs(x.rotation[2])>.4).length,offset?7:8)
    assert.ok(frames.every(f=>rig(f).contacts.every(c=>!c.atEnd||c.distance>-.001)))
    near(find(frames[81],'parcel').position[0],.235)
    near(find(end,'parcel').position[0],.235,.003)
    near(find(end,'parcel').position[1],.865)
    assert.equal(rig(frames[81]).holds.length,1)
    assert.equal(rig(frames[82]).holds.length,0)
    assert.ok(rig(end).supports.some(x=>x.body==='parcel'&&x.on==='counter'))
  }
})

test('An overloaded grasp slips without teleporting the parcel',()=>{
  const t=counter()
  t.config.bodies.find(x=>x.id==='parcel').mass=22
  const frames=play(t)
  assert.ok(frames.some(f=>f.events.some(e=>e.reason==='slipped')))
  assert.ok(Math.max(...frames.map(f=>find(f,'parcel').position[1]))<.87)
  near(rig(frames.at(-1)).supports.find(x=>x.body==='parcel').normalLoad,22*9.81,.2)
})

test('Hinge and slider distinguish contact blockers from travel stops and return',()=>{
  for (const clear of [true,false]) {
    const t=cabinet()
    if(clear)for(const x of t.config.bodies.filter(x=>x.id.endsWith('Stop')))x.position[2]-=1.25
    const frames=play(t)
    for(const f of frames) {
      for(const grip of rig(f).holds) {
        assert.ok(Number.isFinite(grip.surfaceGap))
        assert.ok(Math.abs(grip.surfaceGap)<.001)
      }
      assert.ok(!rig(f).contacts.some(c=>[c.a,c.b].includes('frame')))
      for(const [i,j] of rig(f).joints.entries()) {
        assert.ok(j.drift<.001)
        assert.ok(j.value>=-.002&&j.value<t.config.joints[i].limits[1]+.002)
      }
    }
    const [swing,rail]=rig(frames[60]).joints
    if (clear) {
      assert.equal(swing.limit,'max')
      assert.equal(rail.limit,'max')
      assert.equal(swing.blocked.length+rail.blocked.length,0)
    } else {
      assert.deepEqual(swing.blocked,['doorStop'])
      assert.deepEqual(rail.blocked,['railStop'])
      near(swing.value,.627,.002)
      near(rail.value,.229,.002)
    }
    for(const j of rig(frames.at(-1)).joints)near(j.value,0)
  }
})

test('Rest frames can be rotated and translated independently of the authored world axis',()=>{
  const parent={...block('base',[3,0,1],0),rotation:[0,.6,0,.8]}
  const child={...block('moving',[4,0,1]),rotation:[.6,0,0,.8]}
  for (const type of ['hinge','slider']) {
    const cfg={bodies:[parent,child],gravity:[0,0,0],joints:[
      {id:'j',parent:'base',child:'moving',type,axis:type==='hinge'?[0,1,0]:[0,0,1],
        pivot:[3,0,1],limits:[-.75,.75],target:.6}]}
    const f=run(cfg,60).at(-1), p=find(f,'moving').position
    const v=rig(f).joints[0].value
    near(v,.6,.002)
    const expected=type==='hinge'?[3+Math.cos(v),0,1-Math.sin(v)]:[4,0,1+v]
    near(length(sub(p,expected)),0)
  }
})

test('Recorded release keeps a moving grip velocity. Missing tracking and distant grabs are explicit',()=>{
  const cfg={bodies:[block('prop')],gravity:[0,0,0],proxies:[{id:'p',actor:'actor',joint:'palm',radius:.05}]}
  const grab={type:'rigid.grab',body:'prop',proxy:'p'}
  for(const lost of [false,true]){
    const frames=run(cfg,22,i=>frame(i,{actors:lost&&i>=15?[]:[{id:'actor',joints:{palm:[Math.max(0,i-5)*.02,i===0?.5:.15,0]}}],
      events:i===0||i===5?[grab]:i===15?[{type:'rigid.release',body:'prop'}]:[]}))
    assert.ok(frames[0].events.some(e=>e.type==='rigid.missed'))
    const e=frames[15].events.find(e=>e.type==='rigid.released')
    assert.equal(e.reason,lost?'trackingLost':'command')
    near(e.velocity[0],.48,.01)
    assert.ok(find(frames[21],'prop').position[0]>find(frames[15],'prop').position[0]+.1)
  }
})

test('Opposed actor proxies yield, same actor proxies do not self-collide',()=>{
  for(const same of [true,false]){
    const cfg={proxies:[{id:'p',actor:'a',joint:'p',radius:.1},{id:'q',actor:same?'a':'b',joint:'q',radius:.1}]}
    const f=run(cfg,32,i=>frame(i,{actors:['a','b'].map(id=>({id,joints:{p:[-.25+i*.007,1,0],q:[.25-i*.007,1,0]}}))})).at(-1)
    const {contacts,proxies}=rig(f)
    assert.equal(contacts.length,same?0:1)
    if (!same) assert.ok(proxies[1].position[0]-proxies[0].position[0]>.197)
  }
})

test('Grasp channel rebases on transfer and releases when the constraint ends',()=>{
  const f=run({bodies:[block('prop')],gravity:[0,0,0]},25,i=>frame(i,{channels:{grasp:{constraints:i<20?[
    {bodyId:'prop',role:'primary',actorId:i<10?'a':'b',side:'left',bodyTarget:{position:[i*.01,0,0]}}]:[]}}}))
  near(find(f[19],'prop').position[0],.19,.002)
  assert.ok(f[20].events.some(e=>e.reason==='constraintEnded'))
  assert.ok(find(f[24],'prop').position[0]>.23)
})

test('A bouncing sphere reports inter-frame impact separately from final contact',()=>{
  const cfg={gravity:[0,0,0],hz:240,bodies:[
    block('wall',[0,0,0],0,[.1,1,1]),
    {...block('ball',[-.21,0,0]),shape:{type:'sphere',radius:.05},restitution:1,velocity:[8,0,0]}]}
  const f=run(cfg,1)[0]
  assert.ok(rig(f).contacts.some(c=>c.impulse>0&&!c.atEnd))
  near(rig(f).contacts[0].impulse,12,.02)
  assert.equal(rig(f).supports.length,0)
  assert.ok(find(f,'ball').velocity[0]<0)
})

test('Alternative solver factory and failures are explicit',()=>{
  const result=createSystem({backend:config=>config,hz:100})
  assert.equal(result.hz,100)
  assert.throws(()=>createSystem({bodies:[floor,floor]}),/duplicate/)
  assert.throws(()=>createSystem({bodies:[block('x',[0,0,0],-1)]}),/positive/)
})

test('A rising platform carries a load while a tracked capsule leaves and re-enters',()=>{
  const cfg={bodies:[{...floor,mode:'kinematic'},block('load',[0,.1,0],3)],
    proxies:[{id:'trunk',actor:'A',joint:'Pelvis',end:'Chest',radius:.15}]}
  const f=run(cfg,30,i=>frame(i,{bodies:[{id:'floor',position:[0,Math.min(i,20)*.01-.05,0]}],
    actors:i>4&&i<20?[]:[{id:'A',joints:{Pelvis:[.5,.95,0],Chest:[.5,1.45,0]}}]}))
  for(const i of [5,10,20,29])near(find(f[i],'load').position[1],.1+.01*Math.min(i,20))
  near(rig(f.at(-1)).supports[0].normalLoad,29.43,.08)
  assert.equal(rig(f[6]).proxies.length,0)
  near(rig(f[20]).proxies[0].position[1],1.2)
})

test('Impulse scales with inverse mass, and a world point off centre imparts spin',()=>{
  for (const mass of [1,4]) {
    const cfg={gravity:[0,0,0],bodies:[{...block('x',[0,0,0],mass),linearDamping:0}]}
    const f=run(cfg,1,i=>frame(i,{events:[{type:'rigid.impulse',body:'x',impulse:[1,0,0],point:[0,.1,0]}]}))[0]
    near(find(f,'x').velocity[0],1/mass)
    assert.ok(find(f,'x').angularVelocity[2]<0)
  }
})

test('A rejected command cannot pull a distant body through the pose channel',()=>{
  const cfg={bodies:[block('prop')],gravity:[0,0,0],proxies:[{id:'p',actor:'a',joint:'palm',radius:.05}]}
  const sample=i=>frame(i,{actors:[{id:'a',joints:{palm:[2,1,0]}}],
    events:i===0?[{type:'rigid.grab',body:'prop',proxy:'p'}]:[],
    channels:{grasp:{constraints:[{role:'primary',actorId:'a',side:'right',bodyId:'prop',bodyTarget:{position:[2,1,0]}}]}}})
  const out=run(cfg,1,sample)[0]
  assert.ok(out.events.some(e=>e.type==='rigid.missed'&&e.reason==='distance'))
  assert.equal(rig(out).grasp.length,0)
  const last=run({...cfg,graspCommandsOnly:true},12,sample).at(-1)
  assert.deepEqual(find(last,'prop').position,[0,0,0])
})

test('No artificial velocity at rest from the time at which the hand compensates gravity',()=>{
  for(const hz of [120,240]) {
    const frames=run({hz,bodies:[block('x')],proxies:[
      {id:'hand',actor:'a',joint:'wrist',radius:.05}]},25,i=>frame(i,{
      actors:[{id:'a',joints:{wrist:[0,.15,0]}}],
      events:i===0?[{type:'rigid.grab',proxy:'hand',body:'x'}]:i===24?[{type:'rigid.release',body:'x'}]:[]
    }))
    const release=frames.at(-1).events.find(e=>e.type==='rigid.released')
    near(length(release.position),0,.0001)
    near(length(release.velocity),0,.0001)
    assert.ok(find(frames.at(-1),'x').velocity[1]<0)
  }
})

test('Mount acceleration respects actuator limits and leaves a passive rail free',()=>{
  const mass=2,dt=1/24,travel=.03
  function speed(maxForce,active=true) {
    // F·dt/m is exact for the frictionless test mass only.
    const cfg={gravity:[0,0,0],bodies:[{...block('frame'),mode:'kinematic'},
      {...block('panel',[0,.5,0],mass),linearDamping:0}],
      joints:[{id:'rail',type:'slider',parent:'frame',child:'panel',axis:[1,0,0],limits:[-1,1],maxForce}]}
    const frames=run(cfg,2,i=>frame(i,{bodies:[{id:'frame',position:[i*travel,0,0]}],
      events:active&&!i?[{type:'rigid.drive',joint:'rail',target:0}]:[]}))
    return find(frames[1],'panel').velocity[0]
  }
  near(speed(100,false),0)
  for(const force of [1,5,10]) near(speed(force),force*dt/mass,.0001)
  assert.ok(speed(100)>speed(10))
})

test('A moving and turning mount must not drive a hand stationary in its local coordinates',()=>{
  for(const type of ['slider','hinge']) {
    const cfg={bodies:[{...block('frame'),mode:'kinematic'},block('panel',[.35,0,0],1,[.1,.1,.1])],
      proxies:[{id:'tip',actor:'actor',joint:'palm',radius:.04}],
      joints:[{id:'joint',type,parent:'frame',child:'panel',axis:type==='slider'?[1,0,0]:[0,1,0],
        pivot:[0,0,0],limits:[-.75,.75]}]}
    const frames=run(cfg,48,i=>{
      const a=i/24, c=Math.cos(a), s=Math.sin(a)
      const position=[.65*s,0,.2*c-.2]
      const palm=[position[0]+.35*c+.09*s,0,position[2]-.35*s+.09*c]
      return frame(i,{bodies:[{id:'frame',position,rotation:[0,Math.sin(a/2),0,Math.cos(a/2)]}],
        actors:[{id:'actor',joints:{palm}}],events:i?[]:[{type:'rigid.grab',body:'panel',proxy:'tip'}]})
    })
    for(const f of frames) {
      const j=rig(f).joints[0]
      near(j.target,0,1e-5)
      assert.equal(j.limit,null)
      assert.ok(Math.abs(j.value)<.1)
    }
  }
})
