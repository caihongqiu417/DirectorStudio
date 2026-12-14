import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,Quaternion} from 'three'
import {swivel,rehearse} from './index.mjs'
import {inspect,crossCheck,openReview} from './review.mjs'
import {review} from './load.mjs'
import {readPack,bytesOf} from '../pack.mjs'
const bone=p=>({p,q:[0,0,0,1]})
const rig={upper:bone([.04,.2,-.01]),lower:bone([.22,.23,-.14]),hand:bone([.5,.24,.01])}
const delta=(a,b)=>new Vector3(...a).sub(new Vector3(...b))
const mirror=a=>Object.fromEntries(Object.entries(a).map(([k,v])=>[k,bone([-v.p[0],v.p[1],v.p[2]])]))

test('绕肩腕旋转时骨长、腕姿与输入保持，换手时反转符号',()=>{
  const before=structuredClone(rig),p=swivel(rig,.6),q=swivel(mirror(rig),-.6)
  assert.deepEqual(p.upper.p,rig.upper.p)
  assert.deepEqual(p.hand,rig.hand)
  assert.deepEqual(before,rig)
  assert.ok(delta(q.lower.p,mirror(p).lower.p).length()<1e-12)
  for(const [a,b] of [['upper','lower'],['lower','hand']]){
    const prior=delta(rig[b].p,rig[a].p),next=delta(p[b].p,p[a].p)
    assert.ok(prior.applyQuaternion(new Quaternion(...p[a].q)).distanceTo(next)<1e-12)
  }
  const undone=swivel(p,-.6)
  assert.ok(delta(undone.lower.p,rig.lower.p).length()<1e-12)
})
test('直臂、坏姿态和无效转角不能写出',()=>{
  for(const bad of [Infinity,NaN,3.2,null])assert.throws(()=>swivel(rig,bad))
  assert.throws(()=>swivel({...rig,upper:rig.hand},.2),/退化/)
  assert.throws(()=>swivel({upper:bone([0,0,0]),lower:bone([1,0,0]),hand:bone([2,0,0])},.1),/直臂/)
  assert.deepEqual(swivel(rig,0),rig)
})

const home=process.env.SWIVEL_HOME
const jobs=home?await review(home):[]
for(const [i,{input,seal,files,receipt}] of jobs.entries()){
  const {original,parent,candidate,evidence}=input
  const {track,pivot}=await inspect(...await Promise.all([original,parent,candidate].map(readPack)))
  test(i+' · 保持交接点，前臂转动不能挪动腕点，错误副本、时序、轴扭均拒绝',async()=>{
    const {link}=track,t=link.frame
    assert.ok(pivot.includes(t))
    const k=track.keys.find(k=>k.tick===t)
    assert.deepEqual(k.give.nextC,k.give.c)
    assert.equal(k.take.active,false)
    await assert.rejects(rehearse(parent,receipt,{...files,poles:jobs[1-i].files.poles}))
    await assert.rejects(rehearse(parent,receipt,{...files,world:files.world.subarray(1)}))
    const axes={copy:seal.candidate,frames:JSON.parse(files.poles).frames.map(f=>({tick:f.tick,upperRadians:0,forearmRadians:0}))}
    axes.frames[t].upperRadians=.012
    axes.frames[t].forearmRadians=-.034
    const test=()=>rehearse(parent,receipt,{...files,twist:bytesOf(axes)})
    const turned=await test()
    const b=turned.track.keys.find(k=>k.tick===t)
    assert.notDeepEqual(b.give.nextAq,k.give.nextAq)
    assert.notDeepEqual(b.give.nextBq,k.give.nextBq)
    assert.deepEqual(b.give.nextC,k.give.nextC)
    assert.deepEqual(b.give.nextB,k.give.nextB)
    axes.frames[0].upperRadians=.05
    await assert.rejects(test(),/超出/)
    axes.copy=seal.parent
    await assert.rejects(test(),/肘位版/)
  })
  test(i+' · 前臂窗口与手、物件、腕肘和未改部位的独立记录都要完整',async()=>{
    const info=crossCheck(track,pivot,seal.candidate,evidence)
    assert.ok(info.wrist<.001&&info.skin>1)
    for(const change of [e=>e.cover.trial.caps.last--,e=>e.cover.previous.skipped++,
      e=>e.cover.trial.checks.partnerHand.crossed++,e=>e.cover.trial.checks.ownBody.comparisons--,
      e=>e.cover.previous.checks.prop.unresolved++,e=>e.reference.rows[1].wristShiftMm=.005,
      e=>e.change.rows[0].maximumMm[4]=.01,e=>e.native.data.native.bend[0]++,
      e=>e.history.status[10]='',e=>e.report.swept[0]['0-4']=true]){
      const copy=structuredClone(evidence)
      change(copy)
      assert.throws(()=>crossCheck(track,pivot,seal.candidate,copy))
    }
    await assert.rejects(openReview({...input,parent:jobs[1-i].input.parent},seal))
  })
  test(i+' · 明确确认，跨两个版本逐步撤销重做，重开后旧确认作废',async()=>{
    const doc=await openReview(input,seal)
    const save=mode=>doc.commit(doc.current,{...doc.preview(mode),confirm:true})
    const pending=doc.preview('candidate')
    assert.throws(()=>doc.commit(doc.current,pending))
    doc.cancel(pending.token)
    assert.throws(()=>doc.commit(doc.current,{...pending,confirm:true}))
    assert.ok(original.equals(doc.current))
    assert.ok(parent.equals(save('parent')))
    assert.ok(candidate.equals(save('candidate')))
    assert.ok(parent.equals(save('undo')))
    assert.ok(original.equals(save('undo')))
    assert.ok(parent.equals(save('redo')))
    assert.ok(candidate.equals(save('redo')))
    const stale=doc.preview('undo')
    doc.reopen(candidate)
    assert.throws(()=>doc.commit(doc.current,{...stale,confirm:true}))
    assert.throws(()=>doc.reopen(jobs[1-i].input.candidate))
    assert.ok(original.equals(save('undo')))
    assert.ok(parent.equals(save('parent')))
    assert.equal(doc.canRedo,false)
  })
}
