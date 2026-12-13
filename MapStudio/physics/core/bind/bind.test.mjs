import test from 'node:test'
import assert from 'node:assert/strict'
import {createTake,createSession} from '../../index.mjs'
import {bindTake} from './index.mjs'

function fixture(...bodies){
  return {format:'cine/scene@1',coordinates:'RH_Y_UP_METRES_XYZW',fps:24,revision:'test',duration:null,
    bodies,markers:[],interactions:[],events:[],cast:[],meshes:{},source:{path:'HOST_PRIVATE'}}
}
function box(id,position=[0,0,0]){
  return {id,kind:'prop',position,rotation:[0,0,0,1],scale:[1,1,1],geometry:null,
    anchors:[{id:'rim',kind:'support',local:[0,.2,0],normal:[0,1,0]}],
    collision:'solid',proxies:[{id:id+'/p',kind:'box',size:[.4,.2,.4],local:[0,.1,0]}],
    source:{path:'HOST_PRIVATE'},surfaces:[],material:{},mass:null}
}
const hand=(id,x=0)=>({id,fps:24,samples:Array.from({length:10},()=>({
  RightHand:[x,.235,0],RightForearm:[x,.485,0],RightUpperArm:[x+.15,.6,0]
})),proxies:[{joint:'RightHand',radius:.035}]})
function read(take,ticks){
  const timeline=createTake(JSON.parse(JSON.stringify(take)))
  try{return ticks.map(i=>timeline.at(i))}finally{timeline.dispose()}
}
const found=(frame,type)=>frame.events.find(e=>e.type===type)

test('空工程与缺项提示，缺失关节时保留其余动作',()=>{
  const blank=bindTake()
  assert.equal(read(blank.take,[0])[0].actors.length,0)
  const track=hand('A')
  delete track.samples[4].RightHand
  const {take,diagnostics}=bindTake({tracks:[track],bindings:[{id:'未知'}],
    grabs:[{actor:'A',joint:'RightHand',body:'未知',start:0,end:4}]})
  for(const code of ['missing-body','partial-track','missing-joint','unbound-grab'])
    assert.ok(diagnostics.some(d=>d.code===code&&/[\u4e00-\u9fff]/.test(d.message)))
  assert.ok(!take.systems.rigid)
  assert.deepEqual(read(take,[4])[0].actors[0].joints,track.samples[4])
})

test('显示名及编号更换不影响支撑。偏心盒使用真正顶面',()=>{
  for(const [id,actor] of [['A','甲'],['B','__proto__']]){
    const prop=box(id)
    prop.name='任意显示名 '+id
    const input={scene:fixture(prop),tracks:[hand(actor)]}
    const before=structuredClone(input)
    const {take}=bindTake(input)
    assert.deepEqual(input,before)
    assert.ok(!JSON.stringify(take).includes('HOST_PRIVATE'))
    assert.equal(take.systems.actors.tracks[actor].contacts[0].kind,'hand')
    assert.equal(take.systems.actors.surfaces[0].sourceBody,id)
    const [a,b,c]=read(take,[8,0,8])
    assert.deepEqual(a,c)
    assert.ok(found(b,'actor.contact'))
    assert.ok(Math.abs(a.channels.actors[0].contacts[0].gap)<1e-6)
    assert.deepEqual(a.bodies.map(b=>b.id),[id])
    take.systems.scene.scene.bodies[0].position[0]=8
    assert.deepEqual(input,before)
  }
})

test('换位后抓空，原镜头和撤销一致，换位重算支撑',()=>{
  const input={scene:fixture(box('item')),tracks:[hand('lead')]}
  const fixed=bindTake({...input,bindings:[{id:'item',position:[1,0,0]}]})
  assert.equal(fixed.take.systems.actors.tracks.lead.contacts.length,0)
  const make=x=>bindTake({...input,bindings:[{id:'item',mode:'dynamic',mass:.5,position:[x,0,0],supports:[]}],
    grabs:[{body:'item',actor:'lead',joint:'RightHand',start:0,end:5}]}).take
  const session=createSession(make(0))
  const original=read(session.project,[0,5,9])
  assert.ok(found(original[0],'rigid.grabbed'))
  assert.equal(original[0].bodies[0].mass,.5)
  assert.ok(found(original[1],'rigid.released'))
  const move=session.propose(make(-1))
  assert.ok(found(read(move.project,[0])[0],'rigid.missed'))
  assert.deepEqual(read(session.project,[0])[0],original[0])
  session.approve(move.id)
  session.approve(session.undo().id)
  assert.deepEqual(read(session.project,[0,5,9]),original)
})

test('同一演员两只手、编号相似的两位演员都不串代理或探针',()=>{
  const a=hand('1/R'),b=hand('1',1)
  for(const t of [a,b]){
    t.proxies.push({joint:'LeftHand',radius:.035})
    for(const p of t.samples)p.LeftHand=[p.RightHand[0]-.25,.235,0]
  }
  const {take}=bindTake({tracks:[a,b],surfaces:[{kind:'water',id:'field',bounds:[-1,-1,2,1],y:.24,depth:.5}]})
  const p=take.systems.rigid.proxies
  assert.equal(new Set(p.map(x=>x.id)).size,4)
  const [f]=read(take,[0])
  assert.equal(f.channels.rigid.proxies.length,4)
  assert.equal(f.events.filter(e=>e.type==='environment.water.enter'&&e.actor===a.id).length,2)
  assert.throws(()=>bindTake({tracks:[a,a]}),/演员编号重复/)
})

test('旋转、平移应用在动作分析之前，显式支撑可覆盖语义',()=>{
  const t=hand('A',1)
  t.yaw=Math.PI/2
  t.offset=[0,0,1]
  t.rotations=t.samples.map(()=>({RightHand:[0,0,0,1]}))
  const body=box('X')
  body.anchors=[]
  const {take}=bindTake({scene:fixture(body),tracks:[t],bindings:[{id:'X',supports:['hand']}]})
  assert.equal(take.systems.actors.tracks.A.contacts.length,1)
  const {joints,rotations}=take.frames[0].actors[0]
  assert.ok(Math.abs(joints.RightHand[0])<1e-6&&Math.abs(joints.RightHand[2])<1e-6)
  assert.ok(Math.abs(rotations.RightHand[1]-Math.SQRT1_2)<1e-6)
  assert.throws(()=>bindTake({tracks:[t],fps:30}),/帧率/)
  assert.throws(()=>bindTake({tracks:[t],length:3}),/动作长度/)
})

test('自动读取水面语义，缺质量、锁定、超大区域与旧编辑层分别报告',()=>{
  const water=box('A'),locked=box('B'),missing=box('C')
  water.kind='water'
  locked.source.locked=true
  const scene=fixture(water,locked,missing)
  const {take,diagnostics}=bindTake({scene,tracks:[hand('lead')],bindings:[
    {id:'B',mode:'dynamic',mass:1,position:[3,0,0]},
    {id:'C',mode:'dynamic'}],surfaces:[{id:'large',kind:'soil',bounds:[0,0,200,200]}]})
  assert.deepEqual(take.dynamicIds,[])
  assert.equal(take.systems.environment.surfaces[0].y,.2)
  for(const code of ['missing-mass','protected','large-region','pose-protected'])
    assert.ok(diagnostics.some(d=>d.code===code))
  assert.throws(()=>bindTake({scene,layer:{base:'old'}}),/版本/)
})
