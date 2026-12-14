import test from 'node:test'
import assert from 'node:assert/strict'
import {steer,target,armSample} from './solver.mjs'
import {rehearse,readExchange,bound} from './index.mjs'
import {audit,prepareReview} from './review.mjs'
import {readPack,bytesOf,sha} from '../pack.mjs'
import {load} from './load.mjs'
const joint=p=>({p,q:[0,0,0,1]})
const pose={upper:joint([0,0,0]),lower:joint([.26,.025,-.11]),hand:joint([.45,.05,.02])}
const distance=(a,b)=>Math.hypot(...a.p.map((x,i)=>x-b.p[i]))

test('镜像后两骨等长，腕向和输入不变',()=>{
  const source=structuredClone(pose)
  const mirror=Object.fromEntries(Object.entries(pose).map(([k,v])=>[k,joint(target(v.p))]))
  const delta=[.006,-.035,.01]
  const result=steer(pose,delta).pose,reflected=steer(mirror,target(delta)).pose
  for(const [a,b] of [['upper','lower'],['lower','hand']]){
    assert.ok(Math.abs(distance(pose[a],pose[b])-distance(result[a],result[b]))<1e-10)
    assert.ok(distance(reflected[b],joint(target(result[b].p)))<1e-10)
  }
  assert.deepEqual(result.hand.q,pose.hand.q)
  assert.deepEqual(pose,source)
  assert.deepEqual(steer(pose,[0,0,0]).pose,source)
})
test('无可靠肘弯、够不到和残缺骨架一律拒绝',()=>{
  assert.throws(()=>steer(pose,[1,0,0]),/臂展/)
  assert.throws(()=>steer(pose,[Infinity,0,0]),/肩肘腕/)
  assert.throws(()=>steer({upper:joint([0,0,0]),lower:joint([.3,0,0]),hand:joint([.6,0,0])},[-.01,0,0]),/直臂/)
  assert.throws(()=>armSample({joints:[]},'Left'),/缺少/)
  assert.throws(()=>bound({handoffs:[{giver:'A',receiver:'B',missOnPurpose:true}]}),/落空/)
})
const home=process.env.EXCHANGE_HOME
const jobs=home?await load(home):[]
for(const [i,job] of jobs.entries()){
  const {input,seal,files,receipt}=job,{original,candidate,evidence}=input
  const {doc}=await readPack(candidate),track=await readExchange(doc),cut=track.link.frame
  test(i+' · 正反采样一致，拒绝交换作品、修改交接帧和不完整骨架',async()=>{
    const repeated=await rehearse(original,receipt,files)
    assert.equal(repeated.signature,seal.candidate)
    assert.ok(track.keys.some(k=>k.give.active)&&track.keys.some(k=>k.take.active))
    assert.ok(!track.keys.some(k=>k.tick===cut))
    await assert.rejects(rehearse(original,receipt,{...files,target:jobs[1-i].files.target}),/完整正反/)
    await assert.rejects(rehearse(original,receipt,{...files,world:files.world.subarray(1)}),/采样内容/)
    const plan=JSON.parse(files.target)
    plan.frames[cut].giverDelta=[0,.001,0]
    await assert.rejects(rehearse(original,receipt,{...files,target:bytesOf(plan)}),/交接帧/)
    for(const change of [d=>d.actors.find(a=>a.id===track.link.giver).yaw++,d=>d.handoffs[0].frame++,
      d=>d.handoffs[0].holdTrack+=' ',d=>d.handoffs[0].missOnPurpose=true]){
      const copy=structuredClone(doc)
      change(copy)
      await assert.rejects(readExchange(copy))
    }
    const fake=structuredClone(track),d=structuredClone(doc)
    const arm=fake.keys.find(k=>k.give.active).give
    arm.nextB.y+=1
    d.handoffs[0].holdTrack='EX1.'+await sha(bytesOf(fake))+'.'+JSON.stringify(fake)
    await assert.rejects(readExchange(d),/修正时段/)
  })
  test(i+' · 任一帧、帧间或播放器重开失效都不能通过审核',async()=>{
    const roles=evidence.report.summary.roles
    const measurements=audit(track,seal.candidate,evidence)
    assert.ok(measurements.highest<=1.5&&measurements.closest>0)
    for(const change of [e=>e.report.swept[cut-1]['0-1']=1,e=>e.report.rows[2].distances['1-3']=0,
      e=>e.report.rows[cut].owner=track.link.giver,e=>e.report.rows[cut+1].reachable=false,
      e=>e.report.rows[cut].hands[roles.receiver].skinMm=2,e=>e.compare.rows[1].wristTurnDeg=.1,
      e=>e.drift.rows[cut].inactiveMm[4]=.001,e=>e.history.status[5]='',e=>e.history.status[11]='',
      e=>e.history.status[cut+12]='提前应用',e=>e.report.rows.pop()]){
      const copy=structuredClone(evidence)
      change(copy)
      assert.throws(()=>audit(track,seal.candidate,copy))
    }
    await assert.rejects(prepareReview({...input,evidence:jobs[1-i].input.evidence},seal),/试拍记录/)
  })
  test(i+' · 先确认再另存，撤销逐字节还原，旧确认与其他作品失效',async()=>{
    const state=await prepareReview(input,seal)
    const confirm=p=>({...p,confirm:true}),first=state.preview()
    assert.throws(()=>state.commit(state.current,first))
    state.cancel(first.token)
    assert.throws(()=>state.commit(state.current,confirm(first)))
    const stale=confirm(state.preview()),edit=confirm(state.preview())
    assert.throws(()=>state.commit(state.current,stale))
    const bad=state.current
    bad[0]^=1
    assert.throws(()=>state.commit(bad,edit))
    assert.ok(!state.accepted&&original.equals(state.current))
    assert.ok(candidate.equals(state.commit(state.current,edit)))
    assert.ok(state.active)
    const undo=confirm(state.preview())
    assert.equal(undo.mode,'undo')
    assert.ok(original.equals(state.commit(state.current,undo)))
    const redo=confirm(state.preview())
    assert.equal(redo.mode,'redo')
    assert.ok(candidate.equals(state.commit(state.current,redo)))
    const pending=confirm(state.preview())
    state.reopen(original)
    assert.throws(()=>state.reopen(jobs[1-i].input.candidate))
    state.reopen(candidate)
    assert.throws(()=>state.commit(state.current,pending))
    assert.ok(state.active&&!original.equals(state.current))
  })
}
