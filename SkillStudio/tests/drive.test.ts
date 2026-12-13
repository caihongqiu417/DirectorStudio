import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile,writeFile} from 'node:fs/promises'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {humanoidChoices,rigActor,type Pose} from '../motion/index.js'
import {sampleHitResponse} from '../motion/response.js'
import {createStrike} from '../sdk/fighter.js'
import {createRuntime} from '../sdk/runtime.js'
import {bindSlot} from '../sdk/loadout.js'
import {emptyProject,modify,projectSchema,pt,Session} from '../sdk/document.js'

async function actor(id:string){
  // Node 只在内存副本移除贴图引用，实际骨架、蒙皮和动画保持不变。
  const bytes=await readFile(new URL('../public/actors/'+id+'.glb',import.meta.url))
  const n=bytes.readUInt32LE(12),g=JSON.parse(bytes.toString('utf8',20,n+20))
  for(const m of g.materials){
    delete m.pbrMetallicRoughness.baseColorTexture
    delete m.pbrMetallicRoughness.metallicRoughnessTexture
    delete m.normalTexture
  }
  bytes.write(JSON.stringify(g).padEnd(n),20,n)
  return rigActor(id,await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,''))
}

const kinds=['basic','heavy','rising','empowered','sweep'] as const
// 改动前用同一实装骨架 120 Hz 实测，旧工程的右掌路径长度和接触位置，单位米。
const before={
  basic:[2.097,-.213967,1.174107,.616411],
  heavy:[2.458,-.206940,1.149387,.615984],
  rising:[2.130,-.209981,1.211443,.607243],
  empowered:[2.436,-.215030,1.155234,.617483],
  sweep:[2.267,-.218381,1.172115,.618464]
}
const point=()=>new T.Vector3()

test('相同步序在两类实装骨架都能跨过支撑脚，换位和回拖保持路径',async t=>{
  for(const {id} of humanoidChoices){
    const a=await actor(id)
    t.after(()=>a.dispose())
    const s=createStrike('heavy')
    const foot=(side:string)=>a.root.worldToLocal(a.root.getObjectByName('foot_'+side)!.getWorldPosition(point()))
    const sample=(left:number,right:number)=>{
      a.sample({...s,time:s.release,duration:s.release+s.recovery,footwork:{left,right}})
      return [foot('l'),foot('r')]
    }
    const l=sample(1,0),r=sample(0,1)
    assert.ok(l[0].z>l[1].z+.15&&r[1].z>r[0].z+.15,id+' 前脚交替')
    const mid=sample(0,.5)
    assert.ok(mid[1].y>r[1].y+.045,id+' 抬脚')
    a.root.position.set(1,.2,4)
    a.root.rotation.y=-1.32
    const repeat=sample(1,0)
    assert.ok(repeat.every((v,i)=>l[i].distanceTo(v)<1e-5),id+' 重采样')
  }
})

test('远程起手复用幅度与力道，放大动作不改出手挂点',async t=>{
  for(const {id} of humanoidChoices){
    const a=await actor(id)
    t.after(()=>a.dispose())
    for(const action of ['cast','gather'] as const){
      const palm=(time:number,amplitude:number,weight:number)=>{
        a.sample({action,hand:'right',release:.6,time,duration:1,power:1,amplitude,weight})
        return a.point('right')
      }
      const ref=palm(.32,1,1)
      assert.ok(ref.distanceTo(palm(.32,1.6,1))>.003,id+' '+action+' 幅度')
      assert.ok(ref.distanceTo(palm(.32,1,1.6))>.003,id+' '+action+' 力度')
      assert.ok(palm(.6,.4,.4).distanceTo(palm(.6,1.8,1.8))<1e-6,id+' '+action+' 挂点')
    }
  }
})

test('原工程默认增大五种挥击。主拍水平落点保持，支撑脚重算后掌高误差小于半毫米',async t=>{
  const a=await actor('astral')
  t.after(()=>a.dispose())
  const right=a.root.getObjectByName('hand_r')!
  for(const kind of kinds){
    const s=createStrike(kind)
    const [old,x,y,z]=before[kind]
    let last,travel=0,wrist=0
    for(let i=0;i<=Math.round((s.release+s.recovery)*120);i++){
      a.sample({...s,time:i/120,duration:s.release+s.recovery})
      const p=a.point('right')
      if(last){
        travel+=last.p.distanceTo(p)
        wrist=Math.max(wrist,T.MathUtils.radToDeg(last.q.angleTo(right.quaternion)))
      }
      last={p,q:right.quaternion.clone()}
      if(i===Math.round(s.release*120)){
        assert.ok(Math.hypot(p.x-x,p.z-z)<.00001)
        assert.ok(Math.abs(p.y-y)<.0005)
      }
    }
    assert.ok(travel>old*1.12&&wrist<1)
    t.diagnostic(JSON.stringify({kind,old,travel,wrist}))
  }
})

for(const {id} of humanoidChoices)test(id+' | 幅度、发力、换手换位与回拖',async t=>{
  const a=await actor(id)
  t.after(()=>a.dispose())
  const pelvis=a.root.getObjectByName('pelvis')??a.root.getObjectByName('hips')!
  const ankle=a.root.getObjectByName('foot_l')!
  const local=(p:T.Vector3)=>a.root.worldToLocal(p)
  const position=(node:T.Object3D)=>local(node.getWorldPosition(point()))
  for(const kind of kinds){
    const s=createStrike(kind)
    const sample=(u:number,amplitude?:number,weight?:number,hand:Pose['hand']='right')=>{
      a.sample({...s,time:s.release*u,duration:s.release+s.recovery,hand,amplitude,weight})
      return {palm:local(a.point(hand)),hip:position(pelvis),foot:position(ankle)}
    }
    const ref=sample(.5),light=sample(.5,1,.4),heavy=sample(.5,1,1.8)
    const small=sample(.5,.4,1),large=sample(.5,1.8,1)
    assert.ok(small.hip.distanceTo(large.hip)<1e-6,'调幅度不改重心')
    assert.ok(small.palm.distanceTo(large.palm)>.035,'手的弧线没有拉开 '+kind)
    assert.ok(heavy.hip.y<light.hip.y-.007,'重心没有下沉 '+kind)
    assert.ok(heavy.foot.distanceTo(light.foot)<.002,'支撑脚移动 '+kind)
    for(const side of ['right','left','center'] as const){
      const anchor=sample(1,.4,.4,side)
      const other=sample(.55,1.8,1.8,side)
      sample(1.4,.4,1.8,side)
      a.root.position.set(-2,.35,1)
      a.root.rotation.y=-1.37
      assert.ok(anchor.palm.distanceTo(sample(1,1.8,1.8,side).palm)<1e-5,'主拍定位')
      assert.ok(other.palm.distanceTo(sample(.55,1.8,1.8,side).palm)<1e-5,'回拖')
      a.root.position.set(0,0,0)
      a.root.rotation.y=0
    }
    assert.ok(ref.palm.distanceTo(sample(.5,1,1).palm)<1e-5)
  }
})

test('受击零时、轻重回弹、局部侧向、下沉和倒拖均由同一帧求值',async t=>{
  for(const {id} of humanoidChoices){
    const a=await actor(id)
    t.after(()=>a.dispose())
    const hip=a.root.getObjectByName('pelvis')??a.root.getObjectByName('hips')!
    const foot=a.root.getObjectByName('foot_l')!
    const chest=a.root.getObjectByName('spine_03')??a.root.getObjectByName('chest')!
    const local=(b:T.Object3D)=>a.root.worldToLocal(b.getWorldPosition(point()))
    function frame(sec:number,profile:'basic'|'heavy',side:number,on:boolean){
      const r=sampleHitResponse(sec,{profile,side})!
      a.sample({action:'hit',hand:'right',time:r.poseTime,duration:r.duration,release:.12,power:1,
        response:on?r:undefined})
      const q=a.root.getWorldQuaternion(new T.Quaternion()).invert().multiply(chest.getWorldQuaternion(new T.Quaternion()))
      return {chest:a.root.worldToLocal(a.point('chest')),hip:local(hip),foot:local(foot),q}
    }
    const atZero=frame(0,'heavy',1,true)
    assert.ok(atZero.chest.distanceTo(frame(0,'heavy',1,false).chest)<1e-7)
    const changes=[]
    for(const [profile,sec] of [['basic',.055],['heavy',.075]] as const){
      const base=frame(sec,profile,1,false)
      const right=frame(sec,profile,1,true)
      const left=frame(sec,profile,-1,true)
      const yaw=(q:T.Quaternion)=>new T.Euler().setFromQuaternion(q.clone().multiply(base.q.clone().invert()),'YXZ').y
      assert.ok(yaw(right.q)>.09&&yaw(left.q)<-.09,id+' 侧向')
      assert.ok(right.foot.distanceTo(base.foot)<.003,id+' 脚踝')
      assert.ok(base.hip.y>right.hip.y+.015,id+' 髋')
      const recoil=base.chest.z-right.chest.z
      assert.ok(recoil>.02,id+' 后仰 '+recoil)
      changes.push(recoil)
      a.root.position.set(1.24,.15,-3)
      a.root.rotation.y=1.57
      frame(.23,profile,-1,true)
      assert.ok(right.chest.distanceTo(frame(sec,profile,1,true).chest)<1e-5,id+' 反向回拖')
      a.root.position.set(0,0,0)
      a.root.rotation.y=0
    }
    assert.ok(changes[1]>changes[0])
    t.diagnostic(id+' 胸口增加后撤 m '+changes.map(v=>v.toFixed(3)).join(' / '))
  }
})

test('换绑、取消和重开，保持范围、接触、落空与时间',async()=>{
  const runtime=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
  const s=createStrike('basic')
  delete s.expression
  const session=new Session(emptyProject())
  const p={...session.current,aim:pt(0,1.55),actors:session.current.actors.slice(0,2).map((a,i)=>({...a,pos:pt(0,i*1.55)}))}
  session.propose(bindSlot({...p,skills:[s]},s.id,'basic'))
  session.accept()
  const slot=session.current.slots![0].id
  const first=session.current
  const expression={amplitude:1.6,weight:1.3,shade:'ink' as const}
  session.propose(modify(first,s.id,{expression}))
  session.cancel()
  assert.deepEqual(session.current,first)
  session.propose(bindSlot(modify(first,s.id,{expression}),s.id,'ultimate','回旋',slot))
  session.accept()
  const json=JSON.stringify(session.accepted)
  const file=process.env.DRIVE_PROJECT
  if(file)await writeFile(file,json)
  const open=projectSchema.parse(JSON.parse(file?await readFile(file,'utf8'):json))
  assert.equal(open.slots![0].id,slot)
  assert.deepEqual(open.skills[0],{...s,expression})
  for(const z of [1.55,4]){
    const actors=p.actors.map((a,i)=>({...a,pos:pt(0,i*z)}))
    const read=(q:typeof s)=>runtime.sample(q,actors,q.release,pt(0,0),pt(0,z))
    const sample=read(open.skills[0])
    assert.deepEqual(sample,read(s))
    assert.equal(sample.contacts[0].target,z===4?-1:actors[1].id)
  }
})
