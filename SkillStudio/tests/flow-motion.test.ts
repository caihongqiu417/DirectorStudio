import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {overlapPose} from '../app/chainPose.js'
import {rigActor,type Pose} from '../motion/index.js'
import {makeBehavior} from '../sdk/behavior.js'
import {actionDuration,emptyProject,pt} from '../sdk/document.js'
import {createStrike} from '../sdk/fighter.js'
import {buildSequence,type Cast} from '../sdk/kit.js'
import {gestureTime,planSteps} from '../sdk/performance.js'
import {createRuntime} from '../sdk/runtime.js'

const runtime=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
function run(hand:'left'|'right',spacing:number,second:'heavy'|'rising'){
  const actors=emptyProject().actors.slice(0,2).map((e,i)=>({...e,pos:pt(0,i*spacing)}))
  const skills=[createStrike('basic'),createStrike(second),createStrike('basic',1)].map(s=>({...s,hand}))
  for(const [i,s] of skills.slice(1).entries())skills[i].link={next:s.id,when:'finish',passive:false,wait:0}
  return buildSequence(runtime,skills,skills[0].id,actors,()=>({origins:[pt(0,0)],aim:actors[1].pos}))
}
const hit=(c:Cast,fps:number)=>Math.ceil((c.start+c.skill.release)*fps-1e-8)/fps

test('换步先让下一只脚落稳，再撤支撑脚。落空、插入被动与倒拖不打断交接',()=>{
  for(const hand of ['left','right'] as const)for(const fps of [24,30,60]){
    const {casts}=run(hand,1.58,'heavy')
    const track=planSteps(casts,fps)
    const miss=planSteps(run(hand,5,'heavy').casts,fps)
    const layer={...casts[0],passive:true,start:.45}
    const extra=planSteps([casts[0],layer,...casts.slice(1)],fps)
    for(let i=1;i<casts.length;i++){
      const start=hit(casts[i-1],fps),end=hit(casts[i],fps)
      const from=track(start)!.left?'left':'right',to=from==='left'?'right':'left'
      const frames=[]
      let both=false
      for(let n=0;n<=200;n++){
        const t=start+(end-start)*n/200,frame=track(t)!
        frames.push({t,frame})
        assert.deepEqual(extra(t),frame)
        assert.deepEqual(miss(t),frame)
        assert.equal(Math.max(frame[from],frame[to]),1)
        if(frame[to]===1&&frame[from]>.98)both=true
        if(frame[from]<1)assert.equal(frame[to],1)
      }
      assert.ok(both)
      for(const {t,frame} of frames.reverse())assert.deepEqual(track(t),frame)
    }
    const single=planSteps(casts.slice(0,1),fps)
    assert.equal(single(hit(casts[0],fps))?.transfer,undefined)
    const delayed=planSteps([casts[0],{...casts[1],start:1.5}],fps)
    assert.deepEqual(delayed(1),{left:0,right:0})
  }
})

test('原地、连迈同一只脚和施法者位移断开接步，目标的被动位移不打断',()=>{
  const {casts}=run('right',1.58,'rising')
  const [a,b]=casts
  const at=(items:Cast[])=>planSteps(items,30)(.6)!
  assert.ok(at([a,b]).transfer)
  for(const step of ['stay','right'] as const){
    const expression={amplitude:1,weight:1,shade:'light' as const,step}
    assert.equal(at([a,{...b,skill:{...b.skill,expression}}]).transfer,undefined)
  }
  const move={...a,start:.42,passive:true,behavior:makeBehavior('dash'),targets:[a.actors[0].id]}
  assert.equal(at([a,move,b]).transfer,undefined)
  assert.deepEqual(at([a,{...move,targets:[a.actors[1].id]},b]),at([a,b]))
})

test('两手持物，换向与落空。实装三连逐帧复查鞋面侧向净距、交接与髋部轨迹',async t=>{
  const bytes=await readFile(new URL('../public/actors/astral.glb',import.meta.url))
  const n=bytes.readUInt32LE(12),doc=JSON.parse(bytes.toString('utf8',20,20+n))
  for(const m of doc.materials){
    delete m.pbrMetallicRoughness.baseColorTexture
    delete m.pbrMetallicRoughness.metallicRoughnessTexture
    delete m.normalTexture
  }
  bytes.write(JSON.stringify(doc).padEnd(n),20,n)
  const actor=rigActor('astral',await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,''))
  t.after(()=>actor.dispose())
  const mesh=actor.root.getObjectByName('Ranger_Feet') as T.SkinnedMesh
  const attr=mesh.geometry.attributes.position,v=new T.Vector3(),basis=new T.Matrix4()
  const hip=actor.root.getObjectByName('pelvis')!
  for(const hand of ['left','right'] as const)for(const spacing of [1.58,5])for(const kind of ['heavy','rising'] as const){
    const seq=run(hand,spacing,kind),{casts}=seq,fps=30
    const steps=planSteps(casts,fps)
    assert.equal(seq.sample(seq.span).contacts.filter(h=>h.target>0).length,spacing<2?3:0)
    actor.root.position.set(2,.1,-3)
    actor.root.rotation.y=spacing<2?1.1:-2.2
    let clearance=Infinity,low=Infinity,maxDelta=0,previous:T.Vector3|undefined
    for(let i=Math.round(hit(casts[0],fps)*120);i<=Math.round(hit(casts[2],fps)*120);i++){
      const now=i/120,body=seq.sample(now).actor!,footwork=steps(now)
      const pose=(c:Cast,time:number):Pose=>({...c.skill,time:gestureTime(c,time,fps),
        duration:actionDuration(c.skill),footwork})
      const elapsed=now-body.start,fade=Math.min(.19,body.skill.release*.7),prior=casts[body.index-1]
      if(prior&&elapsed<fade)overlapPose(actor,pose(prior,body.start+elapsed*.65),pose(body,now),elapsed/fade)
      else actor.sample(pose(body,now))
      basis.copy(actor.root.matrixWorld).invert()
      const pelvis=hip.getWorldPosition(v).applyMatrix4(basis)
      if(previous)maxDelta=Math.max(maxDelta,pelvis.distanceTo(previous))
      previous=pelvis.clone()
      low=Math.min(low,pelvis.z)
      // 逐顶点投影到角色自身横轴，两个投影区间分离即能排除接触。
      let left=Infinity,right=-Infinity
      for(let j=0;j<attr.count;j++){
        const x=mesh.getVertexPosition(j,v).applyMatrix4(mesh.matrixWorld).applyMatrix4(basis).x
        if(attr.getX(j)>0)left=Math.min(left,x)
        else right=Math.max(right,x)
      }
      clearance=Math.min(clearance,left-right)
    }
    t.diagnostic(JSON.stringify({hand,spacing,kind,clearance,low,maxDelta}))
    assert.ok(clearance>.05)
    assert.ok(low>-.08,'连段髋部退回待机姿势后方')
    assert.ok(maxDelta<.05,'交接期间髋部一帧突移超过 5 cm')
  }
})
