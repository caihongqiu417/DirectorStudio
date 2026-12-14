import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {sampleElbow} from './elbow.mjs'

const root=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project/wrist')
const dir=process.env.WRIST_AUDIT??'audit-hqzfivdb'
assert(/^audit-[\w-]+$/.test(dir))
const load=async(folder,key)=>JSON.parse(await readFile(join(root,folder,key+'.json'),'utf8'))
const identity={x:0,y:0,z:0,w:1}
test('空工程可测的肘弯目标，保持腕向，按作品和帧隔离',()=>{
  const pose={shoulder:{x:0,y:0,z:0},elbow:{x:1,y:0,z:0},wrist:{x:1,y:1,z:0},
    shoulderRotation:identity,forearmRotation:identity,wristRotation:identity}
  const req={tick:2,elbow:{x:0,y:1,z:0}}
  const plan={copy:'sample',requests:[req]}
  const original=structuredClone(pose)
  const out=sampleElbow(plan,'sample',2,pose)
  assert(Math.abs(out.shoulderRotation.z-Math.SQRT1_2)<1e-12)
  assert(Math.abs(out.forearmRotation.z+Math.SQRT1_2)<1e-12)
  assert.deepEqual(out.wristRotation,identity)
  assert.deepEqual(pose,original)
  assert.equal(sampleElbow(plan,'sample',3,pose),null)
  assert.throws(()=>sampleElbow({...plan,requests:[req,req]},'sample',2,pose),/重复/)
  assert.throws(()=>sampleElbow(plan,'other',2,pose),/不匹配/)
})
const skip=!process.env.WRIST_AUDIT&&!existsSync(join(root,dir))
for(const i of [0,1])test('实采腕弯和前臂朝向 '+i,{skip},async()=>{
  const audit=await load(dir,i)
  assert(/^read-[\w-]+$/.test(audit.source))
  const {states}=await load(audit.source,i+'.states')
  const {plan,copy,records}=audit
  assert.equal(audit.intervals.length,states.length-1)
  assert(audit.intervals.every(r=>!r.rows.length))
  const affected=[]
  for(const [index,state] of states.entries()){
    const {tick}=state.row
    const arm=state.row.hands[plan.arm]
    const pose={...state.fitted,shoulderRotation:identity,forearmRotation:state.fitted.forearm,wristRotation:state.fitted.rotation}
    const output=sampleElbow(plan,copy,tick,pose)
    if(!output)continue
    affected.push(tick)
    assert(records[index].candidateDeg<records[index].deliveredDeg)
    assert(records[index].wristDeltaMm<.001)
    const length=sign=>Math.hypot(...['x','y','z','w'].map(k=>output.forearmRotation[k]+sign*arm.forearm[k]))
    assert(Math.min(length(1),length(-1))<1e-5)
    assert.deepEqual(output.wristRotation,pose.wristRotation)
    assert.throws(()=>sampleElbow(plan,copy,tick,{...pose,shoulder:{x:2,y:3,z:1}}))
    assert.throws(()=>sampleElbow(plan,'old',tick,pose))
  }
  assert.deepEqual(affected,[23,24])
})
