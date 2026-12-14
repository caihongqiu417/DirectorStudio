import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {area,baseline} from './prepare.mjs'
import {captureCombined,sampleCombined} from './layer.mjs'

const audit=process.env.COMBINED_AUDIT??'audit-jzi488tp'
const digits=process.env.COMBINED_DIGITS??(audit==='audit-jzi488tp'?'digits-wbcotl59':null)
const bytes=(folder,file)=>{
  assert(/^[a-z]+-[\w-]+$/.test(folder))
  return readFile(join(area,folder,file))
}
const read=async(folder,file)=>JSON.parse(await bytes(folder,file))
const sha=data=>createHash('sha256').update(data).digest('hex')
const manifest=await read(audit,'report.json')
const clips=await baseline(manifest.before)
const originals=await read(manifest.before,'run.json')
const applied=await read(manifest.both,'run.json')
const undone=await read(manifest.undo,'run.json')
const records=await read(manifest.tracks,'report.json')

test('私有播放器启用和撤销轨道，原包的整段状态及四手与道具网格可复现',()=>{
  assert.equal(clips.length,2)
  assert.deepEqual(originals.inputs,undone.inputs)
  assert.deepEqual(originals.binding,applied.binding)
  assert.deepEqual(applied.binding,undone.binding)
  for(const run of [originals,applied,undone])assert(run.nullGfx&&run.rewindGeometry)
})

for(const {k,identity,samples} of clips){
  const plan=captureCombined({...identity,samples})
  const row=s=>sampleCombined(plan,identity,s)
  if(digits)test(k+' 直接读取实采世界指骨，绑定原作品、轨道和整段蒙皮摘要',async()=>{
    const info=await read(digits,'report.json')
    const current=await read(digits,'run.json')
    const record=info.clips.find(c=>c.id===k)
    assert.equal(info.audit,audit)
    assert(current.nullGfx&&current.rewindGeometry)
    assert.equal(record.states,applied.inputs.find(c=>c.id===k).states)
    assert.equal(record.states,sha(await bytes(digits,k+'.states.json')))
    assert.equal(record.native,sha(await bytes(digits,k+'.native.json')))
    const joints=await bytes(digits,k+'.joints.json')
    assert.equal(sha(joints),record.sha)
    const world=JSON.parse(joints)
    assert.equal(world.schema,'cine/world-digits@1')
    for(const key of ['copy','fps','actor','side','duration'])assert.equal(world[key],identity[key])
    assert.equal(world.track,records[k].track)
    assert.equal(world.layer,records[k].layer)
    assert.deepEqual(world.frames,JSON.parse(await bytes(digits,k+'.native.json')).frames)
    assert.equal(world.frames.length,samples.length)
    for(const [t,frame] of world.frames.entries()){
      assert.equal(frame.tick,t)
      assert.equal(frame.joints.length,15)
      assert.deepEqual(frame.joints.map(j=>j.id),samples[t].fingers.joints.map(j=>j.id))
      assert(frame.joints.every(j=>[j.x,j.y,j.z].every(Number.isFinite)))
    }
    assert(record.maxMiddleAngleError<.001)
  })
  test(k+' 从当前肩肘腕和指骨重算，可重开、倒序、禁用和提前结束缓出',async()=>{
    const track=await bytes(manifest.tracks,k+'.combined.json')
    const layer=await bytes(manifest.tracks,k+'.layer.json')
    assert.equal(sha(track),records[k].track)
    assert.equal(sha(layer),records[k].layer)
    assert.equal(records[k].copy,identity.copy)
    assert.equal(applied.inputs.find(a=>a.id===k).track,sha(track))
    assert.deepEqual(track,await bytes(manifest.both,k+'.combined.json'))
    assert.deepEqual(plan,JSON.parse(layer))
    const {frames}=JSON.parse(track)
    for(const s of samples.toReversed()){
      assert.deepEqual(sampleCombined(JSON.parse(layer),identity,s),frames[s.tick])
      assert.equal(sampleCombined(plan,identity,s,{enabled:false}),null)
      assert(!sampleCombined(plan,identity,s,{occupied:true}).fingers.active)
      assert.deepEqual(row(s),frames[s.tick])
    }
    assert.equal(frames[identity.lastHeld].fingers.active,false)
    assert.equal(frames[identity.lastHeld+1].fingers.joints.length,samples[identity.lastHeld].fingers.joints.length)
    assert.equal(frames[identity.lastHeld+plan.fingers.length].fingers.active,false)
  })

  test(k+' 其他真实包、帧率、角色、手、时刻、骨长或指骨映射改变时拒用',()=>{
    const other=clips.find(c=>c.k!==k)
    for(const edit of [other.identity,{copy:other.identity.copy},{actor:'wrong'},{cueId:'other'},
      {side:'Left'},{lastHeld:identity.lastHeld-1},{exchange:identity.exchange+1},{duration:99},{fps:30}]){
      assert.throws(()=>sampleCombined(plan,{...identity,...edit},samples[0]),/重新采样/)
    }
    const arm=structuredClone(samples[identity.exchange])
    arm.arm.shoulder.y+=.1
    assert.throws(()=>row(arm),/骨长/)
    const hand=structuredClone(samples[identity.lastHeld+1])
    hand.fingers.joints[0].id+='-changed'
    assert.throws(()=>row(hand),/绑定变化/)
    assert.throws(()=>captureCombined({...identity,samples:samples.toReversed()}),/采样/)
  })

  test(k+' 整组平移后肘目标跟随，无急跳时保留原动作',()=>{
    const moved=structuredClone(samples)
    for(const {arm,axisPoint} of moved){
      for(const p of [arm.shoulder,arm.elbow,arm.wrist,axisPoint])p.x+=2
    }
    const shifted=captureCombined({...identity,samples:moved})
    assert.equal(shifted.requests.length,plan.requests.length)
    for(const [i,r] of shifted.requests.entries()){
      const original=plan.requests[i]
      assert.equal(r.tick,original.tick)
      assert(Math.abs(r.elbow.x-original.elbow.x-2)<1e-9)
      assert(Math.abs(r.elbow.z-original.elbow.z)<1e-9)
    }
    const frozen=samples.map(s=>({...samples[0],tick:s.tick}))
    assert.deepEqual(captureCombined({...identity,samples:frozen}).requests,[])
  })

  test(k+' 实测肘位与指面连续性改善，所有区间无相交或未决，实物落点保留',async()=>{
    const report=await read(audit,k+'.json')
    assert.equal(report.copy,identity.copy)
    assert.equal(report.layer,records[k].layer)
    assert.equal(report.track,records[k].track)
    assert.equal(report.frames,samples.length)
    assert(report.propAndOtherHandsExact&&report.undo&&report.rewindGeometry)
    assert.deepEqual(report.changed,[...records[k].arm,...records[k].fingers])
    assert(report.maxWristDriftMm<.001&&report.maxJointErrorDeg<.001)
    const exchange=report.rows[identity.exchange]
    assert(exchange.both.bendDeg<exchange.before.bendDeg)
    const free=report.rows[identity.lastHeld+1]
    assert(free.both.fingerStepMm<free.before.fingerStepMm)
    assert(Math.abs(report.rows[report.atImpact.tick].lowestYmm-report.atImpact.gap)<.001)
    for(const label of ['before','both']){
      const sweep=await read(audit,k+'.'+label+'.sweep.json')
      assert.equal(sweep.length,samples.length-1)
      assert(sweep.every((seg,t)=>seg.tick===t&&!seg.rows.length))
    }
  })
}
