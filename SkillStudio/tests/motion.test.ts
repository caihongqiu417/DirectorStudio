import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleTurn} from '../sdk/turn.js'
import {actionDuration,createSkill} from '../sdk/document.js'
import { readFile } from 'node:fs/promises'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { actorChoices, humanoidChoices, rigActor, loadActor, loadMotion, type Actor, type Pose } from '../motion/index'

// Node 没有浏览器图片解码器。保留原 GLB 的骨架、权重和关键帧，只在测试副本移除材质贴图引用。
async function actorFor(id: string) {
  const raw = await readFile(new URL('../public/actors/'+id+'.glb',import.meta.url))
  const length = raw.readUInt32LE(12)
  const doc = JSON.parse(raw.toString('utf8',20,20+length))
  for (const mat of doc.materials) {
    delete mat.pbrMetallicRoughness.baseColorTexture
    delete mat.pbrMetallicRoughness.metallicRoughnessTexture
    delete mat.normalTexture
  }
  raw.write(JSON.stringify(doc).padEnd(length),20,length)
  return rigActor(id,await new GLTFLoader().parseAsync(Uint8Array.from(raw).buffer,''))
}

function shoe(actor: Actor, side: string) {
  const leg = actor.root.getObjectsByProperty('isSkinnedMesh',true).find(m=>m.name.endsWith('_Leg'+side)||m.name==='Ranger_Feet') as THREE.SkinnedMesh
  assert.ok(leg)
  const v = new THREE.Vector3()
  let lowest = Infinity
  for (let i=0;i<leg.geometry.attributes.position.count;i++) {
    if(leg.name==='Ranger_Feet' && (leg.geometry.attributes.position.getX(i)>0)!==(side==='Left')) continue
    lowest = Math.min(lowest,leg.getVertexPosition(i,v).applyMatrix4(leg.matrixWorld).y)
  }
  return lowest
}

const standard: Pose = {time:0,action:'cast',hand:'right',release:.65,duration:1.4,power:1}
test('持续旋转在收势前保持伸臂，支撑脚不离地，回拖不改变姿态',async t=>{
  const actor=await actorFor('ranger')
  const s={...createSkill(),action:'sweep' as const,release:.4,recovery:.9,spin:1.5,duration:2}
  assert.equal(actionDuration(s),3.3)
  const pose=(time:number)=>{
    const pivot=sampleTurn(s,time)
    actor.root.rotation.y=pivot.angle
    actor.sample({...standard,action:s.action,release:s.release,duration:s.release+s.recovery,time:pivot.poseTime,pivot})
  }
  let minReach=Infinity,maxDrift=0,maxGap=0,minLift=Infinity,lastAngle=0
  let position:THREE.Vector3|undefined
  const right=()=>actor.point('right')
  for(let i=0;i<=99;i++){
    const time=i/30
    pose(time)
    const yaw=sampleTurn(s,time).angle
    assert.ok(yaw>=lastAngle-1e-8)
    lastAngle=yaw
    if(i<13||i>71)continue
    minReach=Math.min(minReach,right().distanceTo(actor.point('chest')))
    const foot=actor.root.getObjectByName('foot_l')!.getWorldPosition(new THREE.Vector3())
    position??=foot
    maxDrift=Math.max(maxDrift,foot.distanceTo(position))
    maxGap=Math.max(maxGap,Math.abs(shoe(actor,'Left')))
    minLift=Math.min(minLift,shoe(actor,'Right'))
  }
  t.diagnostic(JSON.stringify({minReach,maxDrift,maxGap,minLift}))
  assert.ok(Math.abs(lastAngle-6*Math.PI)<1e-6)
  assert.ok(minReach>.45&&maxDrift<.075&&maxGap<.015&&minLift>.05)
  const idle=right()
  pose(1.6);const ref=right()
  pose(0);assert.ok(idle.distanceTo(right())<.1)
  pose(1.6);assert.ok(right().distanceTo(ref)<1e-5)
})
for (const {id} of humanoidChoices) {
  test(id+' | 逐帧检验鞋底、左右掌、离手、收势、腾空、行走和冻结',async () => {
    const actor = await actorFor(id)
    actor.sample(standard)
    const rest = actor.point('right')
    const foot = actor.root.getObjectByName('foot_l')!
    const support = foot.getWorldPosition(new THREE.Vector3())
    let maxLift=0, drift=0, worstGround=0
    for (const action of ['cast','gather','leap','sweep','hit','move','frozen'] as const) {
      for (let frame=0;frame<=42;frame++) {
        actor.sample({...standard,action,time:frame/30})
        const shoeY = Math.min(shoe(actor,'Left'),shoe(actor,'Right'))
        if (action==='leap' && frame!==0 && frame!==42) {
          maxLift = Math.max(maxLift,shoeY)
          assert.ok(shoeY > -.025,action+' '+frame+' '+shoeY)
        } else {
          worstGround = Math.max(worstGround,Math.abs(shoeY))
        }
        if (action==='cast' || action==='gather' || action==='sweep') {
          drift = Math.max(drift,foot.getWorldPosition(new THREE.Vector3()).distanceTo(support))
        }
        const a = actor.point('left'), b = actor.point('right')
        assert.ok(a.lerp(b,.5).distanceTo(actor.point('center')) < 1e-6)
      }
    }
    assert.ok(worstGround < .003,'落地误差 '+worstGround)
    assert.ok(maxLift > .18,'腾空 '+maxLift)
    assert.ok(drift < .02,'承重脚漂移 '+drift)
    actor.sample({...standard,time:standard.release})
    const release = actor.point('right')
    assert.ok(release.z-rest.z > .23,'手向前推送 '+(release.z-rest.z))
    actor.sample({...standard,time:standard.duration})
    assert.ok(rest.distanceTo(actor.point('right'))<.04)
    actor.sample({...standard,time:standard.release,hand:'left'})
    const mirrored = actor.point('left')
    assert.ok(mirrored.x>0 && release.x<0 && Math.abs(mirrored.z-release.z)<.06,
      '左右手离手位置 '+JSON.stringify({mirrored,release}))
    actor.sample({...standard,time:standard.release,power:.5})
    const restrained=actor.point('right')
    actor.sample({...standard,time:standard.release,power:1.5})
    assert.ok(restrained.distanceTo(actor.point('right'))>.04,'改变发力幅度后手臂未跟进')
    actor.sample({...standard,time:.32,action:'frozen'})
    const frozen = actor.point('right')
    actor.sample({...standard,time:.7,action:'frozen'})
    assert.ok(frozen.distanceTo(actor.point('right'))<.001)
    actor.sample({...standard,time:.7,action:'frozen',showFx:false})
    const mesh=actor.root.getObjectsByProperty('isSkinnedMesh',true)[0] as THREE.SkinnedMesh
    assert.equal((mesh.material as THREE.MeshStandardMaterial).emissiveIntensity,0)
    const channel={count:3,interval:.175}
    actor.sample({...standard,time:.8,release:.8,channel})
    const first=actor.point('right')
    for(let frame=24;frame<=35;frame++){
      actor.sample({...standard,time:frame/30,release:.8,channel})
      assert.ok(first.distanceTo(actor.point('right'))<.09,'引导阶段提前收手 '+frame)
    }
    const adult = ['ranger','astral','ember'].includes(id)
    const frames = adult?40:32
    const stride = adult?1.375:.86*actor.root.children[0].scale.y
    let walkDrift=0, walkGround=0
    // 脚跟着地后至前掌蹬离之前，跟踪同一支撑点，排除换脚阶段。
    for (const side of ['l','r']) {
      const toe = actor.root.getObjectByName((adult?'ball_':'toes_')+side)!
      let planted:THREE.Vector3|undefined
      for (let j=adult?6:4;j<=(adult?14:13);j++){
        const frame = j+(side==='l'?0:frames/2)
        const distance = stride*frame/frames
        actor.root.position.z=distance
        actor.sample({...standard,action:'move',time:frame/30,distance,speed:30*stride/frames})
        const now=toe.getWorldPosition(new THREE.Vector3()).setY(0)
        planted??=now
        walkDrift=Math.max(walkDrift,planted.distanceTo(now))
        walkGround=Math.max(walkGround,Math.abs(shoe(actor,side==='l'?'Left':'Right')))
        if(process.env.MOTION_STATS) console.log({id,frame,drift:walkDrift,yl:shoe(actor,'Left'),yr:shoe(actor,'Right')})
      }
    }
    assert.ok(walkGround<.004,'支撑脚鞋底离地 '+walkGround)
    assert.ok(walkDrift<.035,'行走支撑点水平漂移 '+walkDrift)
    actor.root.position.set(3,.2,2)
    actor.root.rotation.y = .53
    actor.sample({...standard,time:standard.release})
    assert.ok(actor.root.localToWorld(release).distanceTo(actor.point('right'))<1e-5)
    console.log(id, {maxLift,drift,worstGround,walkDrift,walkGround})
    actor.dispose()
  })
}

function smallBvh(){
  const arm=(side:string,s:number)=>`
JOINT mixamorig:${side}Arm
{
  OFFSET ${s*22} 45 0
  CHANNELS 3 Zrotation Xrotation Yrotation
  JOINT mixamorig:${side}ForeArm
  {
    OFFSET ${s*29} 0 0
    CHANNELS 3 Zrotation Xrotation Yrotation
    JOINT mixamorig:${side}Hand
    {
      OFFSET ${s*27} 0 0
      CHANNELS 3 Zrotation Xrotation Yrotation
      End Site
      {
        OFFSET ${s*9} 0 0
      }
    }
  }
}`
  const frames=Array.from({length:31},(_,i)=>[0,95,0,0,0,0,...Array(9).fill(0),0,0,3*i,0,0,0,0,0,0].join(' ')).join('\n')
  return new TextEncoder().encode(`HIERARCHY
ROOT mixamorig:Hips
{
  OFFSET 0 0 0
  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
  ${arm('Left',1)}
  ${arm('Right',-1)}
}
MOTION
Frames: 31
Frame Time: 0.033333333
${frames}`).buffer
}

test('GLB 多剪辑与 BVH 双臂骨架 | 剪辑、变速、变朝向、跨骨架和回拖', async()=>{
  const raw=await readFile(new URL('../public/actors/mage.glb',import.meta.url))
  const pack=await loadMotion('自带魔法.GLB',Uint8Array.from(raw).buffer)
  assert.equal(pack.clips.length,9)
  const clip=pack.clips.find(c=>c.name==='Spellcast_Shoot')!
  assert.ok(clip.joints>=15)
  const upper=(await loadMotion('短施法.bvh',smallBvh())).clips[0]
  assert.equal(upper.name,'短施法')
  for(const id of ['mage','ranger']) {
    const actor=await actorFor(id)
    actor.root.rotation.y=1.43
    actor.root.position.set(1.23,0,.54)
    const local=()=>actor.root.worldToLocal(actor.point('right'))
    actor.sample(standard)
    const rest=local()
    const motion={clip,start:0,end:clip.duration,speed:1}
    actor.sample({...standard,time:8/30,motion})
    const release=local()
    const relative=()=>actor.point('right').sub(actor.point('feet'))
    const handFromRoot=relative()
    assert.ok(release.z>rest.z+.18,'手未向前伸出 '+id+' '+JSON.stringify({rest,release}))
    actor.sample({...standard,time:7/30,motion:{...motion,start:1/30}})
    // 裁剪后平移以裁入帧为原点，比较相对根节点的姿态。
    assert.ok(handFromRoot.distanceTo(relative())<.003,'裁剪后同一帧姿态变化')
    actor.sample({...standard,time:4/30,motion:{...motion,speed:2}})
    assert.ok(release.distanceTo(local())<.003,'两倍速对齐失败')
    const bvh={clip:upper,start:.1,end:.95,speed:1}
    actor.sample({...standard,time:.75,motion:bvh})
    const extended=local()
    actor.sample({...standard,time:.15,motion:bvh})
    assert.ok(extended.z-local().z>.2,'BVH 旋转未重定向 '+id+' '+JSON.stringify({extended,start:local()}))
    actor.sample({...standard,time:8/30,motion})
    assert.ok(release.distanceTo(local())<.00001,'倒拖出现漂移')
    actor.sample(standard)
    assert.ok(rest.distanceTo(local())<.00001,'切回未导入状态失败')
    assert.throws(()=>actor.sample({...standard,motion:{...motion,end:0}}),/裁剪/)
    actor.dispose()
    console.log(id,{rest,release,extended})
  }
})
test('拒绝非动作文件、损坏的 GLB、损坏的 BVH 和非人形骨骼',async()=>{
  await assert.rejects(()=>loadMotion('音效.mp3',new ArrayBuffer(10)),/GLB/)
  await assert.rejects(()=>loadMotion('残缺.glb',new ArrayBuffer(30)),/完整/)
  await assert.rejects(()=>loadMotion('残缺.bvh',new ArrayBuffer(30)),/BVH/)
  const nonhuman=new TextEncoder().encode(new TextDecoder().decode(smallBvh()).replaceAll('Arm','Wing')).buffer
  await assert.rejects(()=>loadMotion('四足.bvh',nonhuman),/骨架/)
})

test('成人弓步换到短腿角色时，检查贴地一侧的手掌',async()=>{
  const raw=await readFile(new URL('../public/actors/ranger.glb',import.meta.url))
  const pack=await loadMotion('表演.glb',Uint8Array.from(raw).buffer)
  const clip=pack.clips.find(c=>c.name==='Throw')!
  for(const id of ['mage','rogue','knight']) {
    const actor=await actorFor(id)
    const motion={clip,start:0,end:clip.duration,speed:1}
    let y=Infinity
    for(let frame=0;frame<=40;frame++) {
      actor.sample({...standard,time:frame/30,motion})
      y=Math.min(y,actor.point('right').y,actor.point('left').y)
    }
    assert.ok(y>.07,id+' 最低掌心 '+y)
    actor.dispose()
  }
})

test('曦羽灵枭 | 双翼挂点、引导、击退、冻结、腾空、外来手势和世界坐标回拖',async()=>{
  assert.equal(actorChoices.at(-1)?.id,'owl')
  const a=await loadActor('owl')
  const stage=new THREE.Group()
  stage.add(a.root)
  const pick=(options:Partial<Pose>)=>{
    a.sample({...standard,...options})
    return a.point('right')
  }
  const rest=pick({time:0})
  let lowest=Infinity
  for(const action of ['idle','move','cast','gather','sweep','leap','hit','frozen'] as const){
    for(let i=0;i<=42;i++){
      const right=pick({action,time:i/30})
      assert.ok(right.lerp(a.point('left'),.5).distanceTo(a.point('center'))<1e-7)
      lowest=Math.min(lowest,new THREE.Box3().setFromObject(a.root,true).min.y)
    }
  }
  assert.ok(lowest>0,'扑翼不能触地 '+lowest)
  const launch=pick({time:.65})
  assert.ok(launch.z-rest.z>.45)
  pick({time:.65,hand:'left'})
  assert.ok(a.point('left').x>0&&launch.x<0&&Math.abs(a.point('left').z-launch.z)<.035)
  assert.ok(pick({time:.65,action:'leap'}).y-launch.y>.6)
  const channel={count:3,interval:.175}
  for(let i=0;i<3;i++)assert.ok(pick({channel,time:.65+i*.175}).distanceTo(launch)<1e-5)
  const idle=pick({action:'idle',time:.09})
  assert.ok(pick({action:'hit',time:.09}).distanceTo(idle)>.08)
  const still=pick({action:'frozen',time:.35})
  const mat=(a.root.getObjectByName('breastplate') as THREE.Mesh).material as THREE.MeshStandardMaterial
  assert.ok(mat.emissiveIntensity>.4)
  assert.ok(pick({action:'frozen',time:.8,showFx:false}).distanceTo(still)<1e-7)
  assert.equal(mat.emissiveIntensity,0)
  const {clips:[clip]}=await loadMotion('抬手.bvh',smallBvh())
  const motion={clip,start:.1,end:.98,speed:1}
  const near=pick({motion,time:.14})
  const far=pick({motion,time:.81})
  assert.ok(far.z-near.z>.11)
  assert.ok(pick({motion,time:.14}).distanceTo(near)<1e-6)
  stage.position.set(1,.5,-3)
  a.root.rotation.y=1.4
  const rotated=pick({time:.65})
  assert.ok(rotated.distanceTo(a.root.localToWorld(launch.clone()))<1e-5)
  a.dispose()
  assert.equal(stage.children.length,0)
  console.log('owl',{lowest,launch,rest})
})
