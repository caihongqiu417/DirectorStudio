import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import test from 'node:test'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {overlapPose} from '../app/chainPose.js'
import {HeldProps} from '../app/props.js'
import {rigActor,type Actor,type Pose} from '../motion/index.js'
import {actionDuration,projectSchema} from '../sdk/document.js'
import {buildSequence} from '../sdk/kit.js'
import {gestureTime,planSteps} from '../sdk/performance.js'
import {createRuntime} from '../sdk/runtime.js'

const hz=120
const sides=['left','right'] as const
const v=()=>new T.Vector3()
async function loadActor(){
  const bytes=await readFile(new URL('../public/actors/astral.glb',import.meta.url))
  const n=bytes.readUInt32LE(12),doc=JSON.parse(bytes.toString('utf8',20,20+n))
  for(const m of doc.materials){
    delete m.pbrMetallicRoughness.baseColorTexture
    delete m.pbrMetallicRoughness.metallicRoughnessTexture
    delete m.normalTexture
  }
  bytes.write(JSON.stringify(doc).padEnd(n),20,n)
  return rigActor('astral',await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,''))
}

// 每只鞋的水平位置跟踪待机时选出的同一顶点，垂直高度逐帧找最终蒙皮最低点。
function sole(a:Actor,left:boolean){
  const mesh=a.root.getObjectByName('Ranger_Feet') as T.SkinnedMesh
  const pos=mesh.geometry.attributes.position,p=v()
  const ids=Array.from({length:pos.count},(_,i)=>i).filter(i=>(pos.getX(i)>0)===left)
  const world=(i:number)=>mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld)
  const index=ids.reduce((best,i)=>world(i).y<world(best).y?i:best)
  return ()=>{
    const foot=world(index).clone()
    for(const i of ids)foot.y=Math.min(foot.y,world(i).y)
    return foot
  }
}

type Hold={side:string,plant:number,start:number,end:number,drift:number,ground:number,activeGround:number}
function monitor(a:Actor,side:typeof sides[number]){
  const sample=sole(a,side==='left'),origin=sample(),anchor=v()
  const holds:Hold[]=[]
  let hold:Hold|undefined,lift=0,travel=0,speed=0
  const previous=origin.clone()
  return {
    read(i:number,amount:number,active:boolean){
      const foot=sample()
      speed=Math.max(speed,foot.distanceTo(previous)*hz)
      previous.copy(foot)
      lift=Math.max(lift,foot.y)
      travel=Math.max(travel,Math.hypot(foot.x-origin.x,foot.z-origin.z))
      if(amount>0&&amount<1){hold=undefined;return foot}
      // 落脚后重新计漂移。相邻技能混合期间如仍在支撑，不重置基准。
      if(!hold||hold.plant!==amount){
        anchor.copy(foot)
        hold={side,plant:amount,start:i,end:i,drift:0,ground:0,activeGround:0}
        holds.push(hold)
      }
      hold.end=i
      hold.ground=Math.max(hold.ground,Math.abs(foot.y))
      if(active)hold.activeGround=Math.max(hold.activeGround,Math.abs(foot.y))
      hold.drift=Math.max(hold.drift,Math.hypot(foot.x-anchor.x,foot.z-anchor.z))
      return foot
    },
    result:()=>({side,idle:origin.toArray(),lift,travel,speed,holds})
  }
}

test('三连 | 双足交替支撑、换手与换位落空，120 Hz 实装蒙皮',async t=>{
  const a=await loadActor(),held=new HeldProps(new T.Group())
  t.after(()=>{a.dispose();held.dispose()})
  const runtime=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
  const p=projectSchema.parse(JSON.parse(await readFile(new URL('../examples/18-ink-chain.skillproject',import.meta.url),'utf8')))
  const joints=['pelvis','spine_03','thigh_l','thigh_r','calf_l','calf_r','foot_l','foot_r']
    .map(name=>a.root.getObjectByName(name)!)
  const cases=[]
  for(const hand of sides)for(const spacing of [1.58,5]){
    const skills=p.skills.map(s=>({...s,hand}))
    const actors=p.actors.slice(0,2).map((actor,i)=>({...actor,pos:{x:0,y:0,z:i*spacing}}))
    const sequence=buildSequence(runtime,skills,skills[0].id,actors,s=>{
      a.sample({...s,...s.expression,time:s.release,duration:s.release+s.recovery})
      return {origins:[held.point(a,s,s.release)],aim:actors[1].pos}
    },p.graph?.edges,p.graph?.behaviors)
    const {casts}=sequence,steps=planSteps(casts,p.fps)
    assert.equal(casts.length,3)
    const hits=sequence.sample(sequence.span).contacts.filter(c=>c.target===actors[1].id&&!c.immune)
    assert.equal(hits.length,spacing===1.58?3:0)
    a.sample({...skills[0],action:'idle',time:0,duration:1})
    const feet=sides.map(side=>monitor(a,side))
    let previous:T.Quaternion[]|undefined,delta:T.Quaternion[]|undefined
    const peak={degrees:0,joint:'',i:0},legPeak={...peak},change={...peak}
    const last=casts.at(-1)!,end=last.start+actionDuration(last.skill)
    const frames=[]
    for(let i=0;i<=Math.ceil(end*hz);i++){
      const now=i/hz,body=sequence.sample(now).actor!,footwork=steps(now)!
      const pose=(cast:typeof body,time:number):Pose=>({...cast.skill,...cast.skill.expression,
        time:gestureTime(cast,time,p.fps),footwork,duration:cast.skill.release+cast.skill.recovery})
      const elapsed=now-body.start,fade=Math.min(.19,body.skill.release*.7),prior=casts[body.index-1]
      if(prior&&elapsed<fade&&prior.start+actionDuration(prior.skill)>body.start+1e-7)
        overlapPose(a,pose(prior,body.start+elapsed*.65),pose(body,now),elapsed/fade)
      else a.sample(pose(body,now))
      const q=joints.map(j=>j.getWorldQuaternion(new T.Quaternion()))
      if(previous){
        const turn=q.map((rot,k)=>rot.clone().multiply(previous![k].invert()))
        for(const [k,rot] of turn.entries()){
          const degrees=T.MathUtils.radToDeg(rot.angleTo(new T.Quaternion())),joint=joints[k].name
          if(degrees>peak.degrees)Object.assign(peak,{degrees,joint,i})
          if(k>=2&&degrees>legPeak.degrees)Object.assign(legPeak,{degrees,joint,i})
          if(delta){
            const difference=T.MathUtils.radToDeg(rot.angleTo(delta[k]))
            if(difference>change.degrees)Object.assign(change,{degrees:difference,joint,i})
          }
        }
        delta=turn
      }
      previous=q
      // 首尾与原始待机混合，保留整段高度，另量完全承重段。始终至少有一只鞋贴地。
      const active=now>=skills[0].release*.15&&now<=end-last.skill.recovery*.14
      const [left,right]=feet.map((foot,k)=>foot.read(i,footwork[sides[k]],active))
      assert.ok(Math.abs(Math.min(left.y,right.y))<.005,'支撑中悬空或穿地 '+i)
      frames.push({i,footwork,left:left.toArray(),right:right.toArray(),hip:joints[0].getWorldPosition(v()).toArray()})
    }
    const row={hand,spacing,hits:hits.length,peak,legPeak,change,feet:feet.map(f=>f.result())}
    cases.push({...row,frames})
    t.diagnostic(JSON.stringify(row))
  }
  if(process.env.STEP_SOLE_REPORT)await writeFile(process.env.STEP_SOLE_REPORT,JSON.stringify({hz,cases},null,2))
  for(const row of cases){
    assert.ok(row.peak.degrees<12,JSON.stringify(row.peak))
    for(const foot of row.feet){
      assert.ok(foot.lift>.06&&foot.travel>.13&&foot.holds.some(h=>h.plant===1&&h.end-h.start>=4),foot.side)
      for(const h of foot.holds){
        assert.ok(h.activeGround<.005&&h.drift<.006,JSON.stringify(h))
        assert.ok(h.ground<Math.max(.005,Math.abs(foot.idle[1])+.001),JSON.stringify(h))
      }
    }
  }
})
