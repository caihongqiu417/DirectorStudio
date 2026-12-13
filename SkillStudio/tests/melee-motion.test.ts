import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {overlapPose} from '../app/chainPose.js'
import {HeldProps} from '../app/props.js'
import {rigActor,type Actor,type Pose} from '../motion/index.js'
import {createStrike} from '../sdk/fighter.js'
import type {Skill} from '../sdk/model.js'

const kinds=['basic','heavy','rising','empowered','sweep'] as const
const hz=120,spacing=1.60
const pose=(s:Skill,time:number):Pose=>({...s,time,duration:s.release+s.recovery})
const v=()=>new T.Vector3()
const vertex=(m:T.SkinnedMesh,i:number)=>m.getVertexPosition(i,v()).applyMatrix4(m.matrixWorld)

async function rig(id:string){
  // 仅删除内存副本里 Node 无法读取的贴图引用，保留实装骨架、蒙皮及原有动作片。
  const bytes=await readFile(new URL('../public/actors/'+id+'.glb',import.meta.url))
  const length=bytes.readUInt32LE(12),doc=JSON.parse(bytes.toString('utf8',20,20+length))
  for(const m of doc.materials){
    delete m.pbrMetallicRoughness.baseColorTexture
    delete m.pbrMetallicRoughness.metallicRoughnessTexture
    delete m.normalTexture
  }
  bytes.write(JSON.stringify(doc).padEnd(length),20,length)
  return rigActor(id,await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,''))
}

function leftSole(a:Actor){
  const mesh=a.root.getObjectByName('Ranger_Feet') as T.SkinnedMesh
  const pos=mesh.geometry.attributes.position
  let low=Infinity,index=-1
  for(let i=0;i<pos.count;i++)if(pos.getX(i)>0){
    const y=vertex(mesh,i).y
    if(y<low){low=y;index=i}
  }
  assert.ok(index>=0)
  return ()=>{
    const pinned=vertex(mesh,index),p=v()
    // 水平跟踪同一蒙皮点，高度另取当帧鞋底最低点，避免把抬跟误判成腾空。
    for(let i=0;i<pos.count;i++)if(pos.getX(i)>0)
      pinned.y=Math.min(pinned.y,mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld).y)
    return pinned
  }
}

// 读取实际发光网格的最远端，排除始终朝摄像机的光晕。
function tipOf(held:HeldProps){
  const model=held.root.getObjectByName('Held/blade')!
  const tip=v()
  model.traverse(o=>{
    if(!(o instanceof T.Mesh)||o.name==='Prop/spark')return
    const a=o.geometry.attributes.position
    for(let i=0;i<a.count;i++){
      const p=model.worldToLocal(o.localToWorld(v().fromBufferAttribute(a,i)))
      if(p.y>tip.y)tip.copy(p)
    }
  })
  assert.ok(tip.y>.9)
  return ()=>model.localToWorld(tip.clone())
}

// 只量静止角色躯干蒙皮的表面间隙，不把技能范围、粒子或点到表面的距离当作穿透深度。
function torsoGap(other:Actor){
  const mesh=other.root.getObjectByName('Ranger_Body') as T.SkinnedMesh
  const index=mesh.geometry.index
  const points=Array.from({length:mesh.geometry.attributes.position.count},(_,i)=>vertex(mesh,i))
  const at=(i:number)=>points[index?index.getX(i):i]
  const faces:T.Triangle[]=[]
  for(let i=0;i<(index?.count??points.length);i+=3)
    faces.push(new T.Triangle(at(i),at(i+1),at(i+2)))
  return (tip:T.Vector3)=>faces.reduce((d,face)=>Math.min(d,face.closestPointToPoint(tip,v()).distanceTo(tip)),Infinity)
}

test('近战 | 实装模型的末端、躯干表面、脚底、髋、腕和收势，含全部 25 种主动接招',async t=>{
  const a=await rig('astral'),other=await rig('ranger'),held=new HeldProps(new T.Group())
  t.after(()=>{a.dispose();other.dispose();held.dispose()})
  const base=createStrike('basic')
  other.root.rotation.y=Math.PI
  other.root.position.z=spacing
  other.sample({...pose(base,0),action:'idle'})
  const gap=torsoGap(other)
  a.sample(pose(base,0))
  held.update(a,base,0)
  const tip=tipOf(held),sole=leftSole(a)
  const hip=a.root.getObjectByName('pelvis')!,wrist=a.root.getObjectByName('hand_r')!
  const rows=[],pairs=[]
  for(const s of [...kinds.map(k=>createStrike(k)),createStrike('basic',1)]){
    const kind=s.melee!.kind,contact=Math.round(s.release*hz),end=Math.round((s.release+s.recovery)*hz)
    let previous,plant:T.Vector3|undefined,high=-Infinity,low=Infinity
    let drift=0,ground=0,tipSpeed=0,wristAngle=0,relativeAngle=0,hipLow=Infinity
    let approach=0,follow=0
    const pre=v(),release=v(),post=v()
    for(let i=0;i<=end;i++){
      const time=i/hz
      a.sample(pose(s,time))
      held.update(a,s,time)
      const point=tip(),q=wrist.getWorldQuaternion(new T.Quaternion()),local=wrist.quaternion.clone()
      if(i===Math.round(.48*contact))pre.copy(point)
      if(i===contact)release.copy(point)
      if(i===contact+Math.round(.16*hz))post.copy(point)
      if(previous){
        const speed=point.distanceTo(previous.point)*hz
        if(i===contact)approach=speed
        if(i===contact+1)follow=speed
        tipSpeed=Math.max(tipSpeed,speed)
        wristAngle=Math.max(wristAngle,T.MathUtils.radToDeg(q.angleTo(previous.q)))
        relativeAngle=Math.max(relativeAngle,T.MathUtils.radToDeg(local.angleTo(previous.local)))
      }
      previous={point,q,local}
      hipLow=Math.min(hipLow,hip.getWorldPosition(v()).y)
      high=Math.max(high,point.y)
      low=Math.min(low,point.y)
      if(i>=contact*.15&&i<=contact+(end-contact)*.86){
        const foot=sole()
        ground=Math.max(ground,Math.abs(foot.y))
        foot.y=0
        plant??=foot
        drift=Math.max(drift,plant.distanceTo(foot))
      }
    }
    // 待机也有呼吸和摆臂，比较同一时刻的待机帧。
    const endTip=tip()
    a.sample({...pose(s,s.release+s.recovery),action:'idle'})
    held.update(a,s,s.release+s.recovery)
    const gapToBody=gap(release),returnGap=tip().distanceTo(endTip)
    // 保持姿态，比较站位近 2 cm，以及移至 2 米的同一帧。
    const at158=gap(release.clone().setZ(release.z+spacing-1.58))
    const at200=gap(release.clone().setZ(release.z+spacing-2))
    const row={kind,contact,release:release.toArray(),gapToBody,at158,at200,pre:pre.toArray(),post:post.toArray(),
      drift,ground,high,low,hipLow,approach,follow,tipSpeed,wristAngle,relativeAngle,returnGap}
    rows.push(row)
    t.diagnostic(JSON.stringify(row))
    assert.ok(Math.abs(release.x)<.025&&Math.abs(release.y-1.30)<.04&&Math.abs(release.z-1.49)<.04)
    assert.ok(gapToBody<.035&&at158<.01&&at200>.35&&returnGap<.0001)
    assert.ok(drift<.003&&ground<.004,'支撑脚 '+kind)
    assert.ok(tipSpeed<15&&wristAngle<10&&relativeAngle<1&&approach>5&&Math.abs(approach-follow)<1.3)
    assert.ok(low>.08&&hipLow<.825)
    if(kind==='rising')assert.ok(post.y-pre.y>1.29&&hipLow<.74)
    if(kind==='heavy')assert.ok(pre.y-post.y>1.31&&hipLow<.74)
    if(kind==='sweep')assert.ok(post.x-pre.x>1.7&&Math.abs(post.y-pre.y)<.27)
    if(kind==='empowered')assert.ok(post.x-pre.x>1.25&&pre.y-post.y>1)
    if(kind==='basic')assert.ok(post.x-pre.x>1.25&&pre.y-post.y<.9)
    a.root.rotation.y=-1.38
    a.root.position.set(-2,.42,3)
    a.sample(pose(s,s.release))
    held.update(a,s,s.release)
    assert.ok(a.root.worldToLocal(tip()).distanceTo(release)<.0001,'换位后回拖 '+kind)
    a.root.position.set(0,0,0)
    a.root.rotation.y=0
  }
  for(const before of kinds)for(const after of kinds){
    const from=createStrike(before),to=createStrike(after,1)
    let prev,plant:T.Vector3|undefined,drift=0,ground=0,speed=0,angle=0
    for(let i=0;i<=24;i++){
      const time=i/hz,u=time/Math.min(.19,to.release*.7)
      const oldTime=from.melee!.chain+time*.65,weight=1-T.MathUtils.smoothstep(u,0,1)
      overlapPose(a,pose(from,oldTime),pose(to,time),u)
      held.update(a,to,time,{skill:from,time:oldTime,weight})
      const point=tip(),q=held.root.quaternion.clone(),foot=sole()
      ground=Math.max(ground,Math.abs(foot.y))
      foot.y=0
      plant??=foot
      drift=Math.max(drift,foot.distanceTo(plant))
      if(i===0){
        held.update(a,from,oldTime)
        assert.ok(point.distanceTo(tip())<.00001,'第一帧仍应保持上一道光形的位置')
      }
      if(prev){
        speed=Math.max(speed,point.distanceTo(prev.point)*hz)
        angle=Math.max(angle,T.MathUtils.radToDeg(q.angleTo(prev.q)))
      }
      prev={point,q}
    }
    const pair={before,after,speed,angle,drift,ground}
    pairs.push(pair)
    assert.ok(speed<22&&angle<10&&drift<.006&&ground<.005,JSON.stringify(pair))
  }
  if(process.env.FIGHTER_REPORT)
    await writeFile(process.env.FIGHTER_REPORT,JSON.stringify({hz,spacing,rows,pairs},null,2))
})
