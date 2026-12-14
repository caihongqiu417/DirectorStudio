import {test} from 'node:test'
import assert from 'node:assert/strict'
import {monotone,pulse,articulate} from './curve.mjs'
import {dist} from '../../../actors/math.mjs'
import {loadpulse,signature} from './index.mjs'

function stage(s='Left',sign=1){
  const w={side:s,start:0,end:11},joint=s+'Shin',id='行人',boxId='矮柜'
  const measured=[],frames=[]
  for(let i=0;i<=w.end;i++){
    const x=.04+.005*i
    const f=[3,0,4],t=[3+sign*.2,.02,4],k=[3+sign*x,Math.sqrt(.42**2-x*x),4]
    const h=[k[0],k[1]+.4,4]
    const j={[s+'Thigh']:h,[joint]:k,[s+'Foot']:f,[s+'Toes']:t,Pelvis:h}
    frames.push({actors:[{id,joints:j,rotations:{}}]})
    const leg={knee:k,actualKnee:[k[0]-(i===6?.029:0)*sign,k[1],4],ankle:f,impulse:i>=5?.4:0,support:true}
    measured.push({joints:j,legs:{[s]:leg}})
  }
  const take={fps:24,frames,metadata:{grade:{id,supports:[w]}},systems:{rigid:{hz:192}}}
  const raw={frames:measured,id,boxId,fps:24}
  const audit={id,boxId,fps:24,hz:192,quick:false,sampled:{samples:89},perBone:{[joint]:{frames:[5,6,7]}}}
  return {take,raw,audit}
}

test('相邻逆序点一起投影，前后顺序保持',()=>{
  assert.deepEqual(monotone([1,5,4,3,7,6,8]),[1,4,4,4,6.5,6.5,8])
  assert.deepEqual(monotone([3,2,1]),[2,2,2])
})
test('换脚与反向都从实际冲量选时，保留脚印、腿长与推进下限',()=>{
  for(const s of ['Left','Right'])for(const sign of [1,-1]){
    const {take,raw,audit}=stage(s,sign)
    const plan=pulse(take,raw,audit,{gain:.75,bias:1.2,minAdvance:.3})
    assert.equal(plan.onset,5)
    assert.equal(plan.peak.i,6)
    assert.equal(plan.side,s)
    const out=articulate(take,plan)
    let last
    for(const [i,f] of out.frames.entries()){
      const j=f.actors[0].joints,source=take.frames[i].actors[0].joints
      const [h,k,a,t]=['Thigh','Shin','Foot','Toes'].map(n=>s+n)
      assert.deepEqual(j[a],source[a])
      assert.deepEqual(j[t],source[t])
      assert(Math.abs(dist(j[k],j[a])-.42)<1e-10&&Math.abs(dist(j[h],j[k])-.4)<1e-10)
      if(last)assert(sign*(j[k][0]-last)>=.3*.005-1e-10)
      last=j[k][0]
    }
    assert.notDeepEqual(take.frames,out.frames)
    assert.deepEqual(take.frames[0],out.frames[0])
    assert.deepEqual(take.frames.at(-1),out.frames.at(-1))
  }
})

test('无冲量、目标没有入箱和重复承重时不生成错误预览',()=>{
  const {take,raw,audit}=stage()
  raw.frames[6].legs.Left.impulse=0
  assert.equal(pulse(take,raw,audit),undefined)
  raw.frames[6].legs.Left.impulse=.1
  const plan=pulse(take,raw,audit)
  audit.perBone.LeftShin.frames=[]
  assert.equal(pulse(take,raw,audit),undefined)
  assert.throws(()=>pulse(take,raw,audit,{gain:NaN}),/参数/)
  take.metadata.grade.supports.push({side:'Right',start:5,end:8})
  assert.throws(()=>articulate(take,plan),/唯一承重/)
})

test('原作或整面复核错配时拒绝修改',async()=>{
  const {take,raw,audit}=stage()
  audit.source=raw.source=await signature(take)
  audit.proof=await signature(raw)
  const request={signature:raw.source,proof:audit.proof,summary:await signature(audit)}
  const before=structuredClone(take)
  const {project,previewOnly}=await loadpulse(take,raw,audit,request)
  assert(previewOnly&&project)
  assert.deepEqual(take,before)
  await assert.rejects(loadpulse(take,raw,{...audit,hz:96},request),/摘要/)
  await assert.rejects(loadpulse(project,raw,audit,request),/摘要/)
})
