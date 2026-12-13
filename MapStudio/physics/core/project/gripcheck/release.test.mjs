import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {captureRelease,sampleRelease} from './release.mjs'

const neutral={x:0,y:0,z:0,w:1}
const held={x:0,y:0,z:Math.SQRT1_2,w:Math.SQRT1_2}
const first={id:'A',raw:neutral,rotation:held}
const second={id:'B',raw:held,rotation:neutral}
const seed={fps:24,lastHeld:3,joints:[first,second]}
const tiny=(a,b)=>assert(Math.abs(a-b)<1e-10)

test('按局部坐标组合，转动原始手指后仍可用，倒序与通道排序无关',()=>{
  const plan=captureRelease(seed)
  const sample=sampleRelease(plan,6,[second,{id:'A',raw:held}])
  assert.equal(sample.weight,.5)
  tiny(sample.joints[0].rotation.z,Math.sin(Math.PI/8))
  tiny(sample.joints[1].rotation.z,Math.sin(3*Math.PI/8))
  const flipped=structuredClone(plan)
  for(const axis of 'xyzw')flipped.offsets[0].delta[axis]*=-1
  assert.deepEqual(sampleRelease(flipped,6,[second,{id:'A',raw:held}]),sample)
})
test('最后持有帧、缓出末帧、新持物和时间窗外均不写手指',()=>{
  const plan=captureRelease({...seed,fps:60,seconds:.2})
  assert.equal(plan.length,12)
  for (const tick of [0,3,15,100])
    assert.deepEqual(sampleRelease(plan,tick,null),{tick,active:false,weight:0,joints:[]})
  assert.equal(sampleRelease(plan,4,seed.joints,{occupied:true}).active,false)
})
test('拒绝非有限值、无效四元数和错误绑定',()=>{
  for (const patch of [{fps:NaN},{lastHeld:-1},{seconds:0},{joints:[]},{joints:[first,first]},
                       {joints:[{...first,raw:{x:0,y:0,z:0,w:0}}]}])
    assert.throws(()=>captureRelease({...seed,...patch}))
  const plan=captureRelease(seed)
  assert.throws(()=>sampleRelease(plan,4,[first]))
  assert.throws(()=>sampleRelease(plan,4,[first,{...second,id:'C'}]))
  assert.throws(()=>sampleRelease(plan,4.5,seed.joints))
})
test('只依赖调用参数，不回写输入，变换时间和名称后结果不变',()=>{
  const saved=structuredClone(seed)
  const old=captureRelease(seed)
  const rows=seed.joints.map((j,i)=>({...j,id:'other'+i}))
  const changed=captureRelease({...seed,lastHeld:72,joints:rows})
  for(let n=0;n<=old.length;n++){
    const select=s=>s.joints.map(j=>j.rotation)
    assert.deepEqual(select(sampleRelease(old,3+n,seed.joints)),select(sampleRelease(changed,72+n,rows)))
  }
  assert.deepEqual(seed,saved)
})

const base=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const report=process.env.GRIP_REPORT??'report-03fedd65'
assert(/^report-[\w-]+$/.test(report))
async function load(dir,file){
  assert(/^[\w-]+$/.test(dir))
  return JSON.parse(await readFile(join(base,'gripcheck',dir,file+'.json'),'utf8'))
}
const norm=q=>{
  const v=[q.x,q.y,q.z,q.w]
  return v.map(k=>k/Math.hypot(...v))
}
for(const id of [0,1]){
  test('真实工程 '+id+' 的可重开轨道与反向逐帧采样',async()=>{
    const meta=await load(report,id+'.sdk')
    const read=await load(meta.source,'run')
    assert(read.nullGfx&&read.rewindChecked)
    const data=await load(read.track,id+'.sdk')
    const archive=await readFile(join(base,'review09',id+'-avoid.directorpack'))
    assert.equal(createHash('sha256').update(archive).digest('hex'),data.copy)
    assert.equal(meta.copy,data.copy)
    const {states}=await load(data.source,id+'.states')
    const player=(await load(meta.source,id+'.states')).states
    const lastHeld=meta.release-1
    const plan=captureRelease({fps:meta.fps,lastHeld,joints:states[lastHeld].fingers.joints})
    assert.deepEqual(plan,data.plan)
    assert.equal(states.length,52)
    for(const row of states.toReversed()){
      const tick=row.row.tick
      const output=sampleRelease(plan,tick,row.fingers.joints)
      assert.deepEqual(output,data.frames[tick])
      assert.deepEqual(player[tick].row,row.row)
      for(const sample of output.joints){
        const a=norm(sample.rotation)
        const b=norm(player[tick].fingers.joints.find(j=>j.id===sample.id).rotation)
        const length=s=>Math.hypot(...a.map((x,i)=>x+s*b[i]))
        assert(Math.min(length(1),length(-1))<1e-5)
      }
    }
  })
  test('真实工程 '+id+' 的四手距离、速度和网格复核',async()=>{
    const [src,sdk,tail]=await Promise.all(['source','sdk','tail'].map(k=>load(report,id+'.'+k)))
    for(const data of [src,sdk,tail]){
      assert(!data.flagged.length)
      assert(data.rows.every((r,t)=>r.tick===t&&r.hands.length===4&&r.hands.every(h=>
          h.padMm>=0&&h.skinMm>=0&&Number.isFinite(h.wristStepDeg)&&Number.isFinite(h.relativeStepDeg))))
    }
    assert.equal(src.impactByVelocity,48)
    assert.deepEqual(tail.changed,[46,47,48])
    assert(tail.maxVelocityChange.value<src.maxVelocityChange.value)
    assert(sdk.referenceMaxVertexMm.every(v=>v<.001))
    assert.equal(sdk.copy,src.copy)
    assert(src.maxReleaseStep.value>75&&sdk.maxReleaseStep.value<18)
    for(const row of sdk.rows){
      assert.deepEqual(row.body,src.rows[row.tick].body)
      assert.deepEqual(row.hands.slice(1),src.rows[row.tick].hands.slice(1))
      assert.equal(row.owner,src.rows[row.tick].owner)
    }
  })
}
