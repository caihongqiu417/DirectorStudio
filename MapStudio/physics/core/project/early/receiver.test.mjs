import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {receiverPreview} from './receiver.mjs'
import {preview} from './candidate.mjs'
import {readPack} from '../pack.mjs'

const root=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project/early')
const checked=process.env.LATE_CHECK??'latecheck-9jgnkcop'
const late=process.env.LATE_COPY??'latecopy-c_2yyw8b'
assert(/^latecheck-[\w-]+$/.test(checked)&&/^latecopy-[\w-]+$/.test(late))
const load=async(dir,file)=>JSON.parse(await readFile(join(root,dir,file),'utf8'))
const plan=await load(late,'early1.plan.json')
const original=await readPack(await readFile(join(root,checked,'early1-before.directorpack')))
const result=await readPack(await readFile(join(root,late,'early1.directorpack')))
const [move]=plan.edits
const cue=original.doc.handoffs.find(c=>c.id===move.cueId)

test('预览与实采副本一致，原件、附件和参数不变',()=>{
  const doc=structuredClone(original.doc),edits=structuredClone(plan.edits)
  const trial=receiverPreview(doc,edits)
  assert.equal(original.signature,plan.source)
  assert.equal(result.signature,plan.copy)
  assert.deepEqual(trial,result.doc)
  for (const [path,digest] of original.hashes)
    if(path!=='project.director')assert.equal(result.hashes.get(path),digest)
  assert.deepEqual(trial.actors.find(a=>a.id===move.actor).poses.pop(),move.key)
  assert.deepEqual(trial,original.doc)
  assert.deepEqual(doc,original.doc)
  assert.deepEqual(edits,plan.edits)
})

test('拒绝非接收手、成功交接、越界、非标准和重复姿势',()=>{
  const reject=edit=>assert.throws(()=>receiverPreview(original.doc,[edit]))
  for(const patch of [{actor:cue.giver},{side:move.side==='Left'?'Right':'Left'},{cueId:''}])
    reject({...move,...patch})
  for(const patch of [{start:cue.frame},{start:cue.carryEnd},{hold:0},{weight:2},{fadeIn:0},{fadeOut:0}])
    reject({...move,key:{...move.key,...patch}})
  for(const patch of [{joint:move.side+'Forearm'},{delayFrames:1},{curve:[1]},{degrees:{x:NaN,y:0,z:1}}])
    reject({...move,key:{...move.key,joints:[{...move.key.joints[0],...patch}]}})
  const ok=structuredClone(original.doc)
  ok.handoffs.find(c=>c.id===cue.id).missOnPurpose=false
  assert.throws(()=>receiverPreview(ok,plan.edits))
  assert.throws(()=>receiverPreview(result.doc,plan.edits))
  assert.throws(()=>receiverPreview(original.doc,[move,move]))
  assert.throws(()=>preview(original.doc,plan.edits))
})

test('重开后的实际四手及道具逐帧通过检查',async()=>{
  const measured=await load(checked,'surface-check.json')
  assert.equal(measured.copy,result.signature)
  assert.deepEqual(measured.rows,Array.from({length:result.doc.duration},(_,tick)=>({tick,pairs:0,handPairs:0})))
  const rows=async mode=>(await load(checked,'early1-'+mode+'.states.json')).states.map(s=>s.row)
  const before=await rows('before'),after=await rows('after')
  assert.equal(before.length,result.doc.duration)
  assert.equal(after.length,result.doc.duration)
  const isReceiver=h=>h.actor===move.actor&&h.hand===move.side
  const changed=[]
  for (const [t,src] of before.entries()){
    const dst=after[t]
    assert.equal(src.hands.length,4)
    assert.equal(dst.hands.length,4)
    if (JSON.stringify(src)===JSON.stringify(dst)) continue
    assert(t>cue.frame&&t<cue.carryEnd-1)
    changed.push(t)
    const keep=row=>({...row,hands:row.hands.filter(h=>!isReceiver(h))})
    assert.deepEqual(keep(src),keep(dst))
  }
  assert(changed.length>0)
})
