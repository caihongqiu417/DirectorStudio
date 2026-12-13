import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {rigActor,type Pose} from '../motion/index.js'

for(const id of ['ranger','astral','ember']){
  test(id+' | 击飞收腿、落地支撑与回拖，根位置只由宿主决定',async t=>{
    const data=await readFile(new URL('../public/actors/'+id+'.glb',import.meta.url))
    const n=data.readUInt32LE(12),doc=JSON.parse(data.toString('utf8',20,20+n))
    for(const m of doc.materials){
      delete m.pbrMetallicRoughness.baseColorTexture
      delete m.pbrMetallicRoughness.metallicRoughnessTexture
      delete m.normalTexture
    }
    data.write(JSON.stringify(doc).padEnd(n),20,n)
    const actor=rigActor(id,await new GLTFLoader().parseAsync(Uint8Array.from(data).buffer,''))
    t.after(()=>actor.dispose())
    const {root}=actor,duration=.68,height=1.2
    root.rotation.y=1.47
    const point=(name:string)=>root.worldToLocal(root.getObjectByName(name)!.getWorldPosition(new T.Vector3()))
    const leg=(s:string)=>{
      const thigh=point('thigh_'+s),knee=point('calf_'+s),foot=point('foot_'+s)
      return {foot,angle:T.MathUtils.radToDeg(thigh.sub(knee).angleTo(foot.clone().sub(knee)))}
    }
    const sample=(time:number,enabled=true)=>{
      const u=T.MathUtils.clamp(time/duration,0,1)
      const pos=new T.Vector3(2,.34+4*height*u*(1-u),-1+.31*u)
      root.position.copy(pos)
      const pose:Pose={time,duration:.62,action:time<.62?'hit':'idle',hand:'right',release:.18,power:1}
      if(enabled)pose.launch={time,duration,height}
      actor.sample(pose)
      assert.ok(pos.distanceTo(root.position)<1e-9)
      return {left:leg('l'),right:leg('r'),hip:point('pelvis'),chest:root.worldToLocal(actor.point('chest'))}
    }
    const shoes=root.getObjectByName('Ranger_Feet') as T.SkinnedMesh
    const shoeHeight=()=>{
      let min=Infinity
      const p=new T.Vector3()
      for(let i=0;i<shoes.geometry.attributes.position.count;i++)
        min=Math.min(min,shoes.getVertexPosition(i,p).applyMatrix4(shoes.matrixWorld).y)
      return min-root.position.y
    }
    let prev,fastest=0,minKnee=180,ground=0
    for(let i=0;i<=108;i++){
      const time=i/120,q=sample(time)
      if(prev){
        fastest=Math.max(fastest,120*q.left.foot.distanceTo(prev.left.foot),120*q.right.foot.distanceTo(prev.right.foot))
      }
      minKnee=Math.min(minKnee,q.left.angle,q.right.angle)
      if(time>=duration)ground=Math.max(ground,Math.abs(shoeHeight()))
      prev=q
    }
    const peak=sample(duration/2),clearance=shoeHeight()
    const normal=sample(duration/2,false),settled=sample(duration+.075),rest=sample(duration+.22)
    const untouched=sample(duration+.22,false),repeat=sample(duration/2)
    t.diagnostic(JSON.stringify({id,fastest,minKnee,ground,clearance,angles:[peak.left.angle,peak.right.angle],
      lift:peak.hip.y-normal.hip.y,crouch:rest.hip.y-settled.hip.y}))
    assert.ok(minKnee>68&&peak.left.angle<108&&peak.right.angle<130)
    assert.ok(peak.left.foot.y-normal.left.foot.y>.24&&peak.right.foot.y-normal.right.foot.y>.13)
    assert.ok(clearance>.065&&ground<.004&&fastest<3)
    assert.ok(Math.abs(peak.hip.y-normal.hip.y)<.002,'宿主抛物线不能重复抬高骨盆')
    assert.ok(rest.hip.y-settled.hip.y>.11&&settled.left.angle<125)
    assert.ok(untouched.left.foot.distanceTo(rest.left.foot)<1e-6&&untouched.chest.distanceTo(rest.chest)<1e-6)
    assert.ok(peak.left.foot.distanceTo(repeat.left.foot)<1e-6&&peak.chest.distanceTo(repeat.chest)<1e-6)
  })
}
