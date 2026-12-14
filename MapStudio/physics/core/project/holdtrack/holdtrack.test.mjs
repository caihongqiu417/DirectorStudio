import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {bytesOf,sha,readPack} from '../pack.mjs'
import {prepareHold,readTrack} from './index.mjs'
import {sample} from './sample.mjs'

const base=process.env.HOLD_PROJECT
const synthetic={id:'offer',giver:'giver',receiver:'receiver',giverHand:'Left',receiverHand:'Right',prop:'prop',
  frame:20,approach:5,carryStart:0,carryEnd:40,release:10,missOnPurpose:false}
async function make(change=()=>{}){
  const cue=structuredClone(synthetic)
  const actors=[{id:cue.giver},{id:cue.receiver}]
  const doc={actors,fps:30,duration:54,handoffs:[cue],props:[{id:cue.prop,asset:'uri'}]}
  const digest='3'.repeat(64),v={x:1,y:1,z:1}
  const track={...cue,cast:actors,link:{...cue},schema:'cine/hold-track@1',source:digest,plan:digest,observed:digest,asset:'uri',
    cue:cue.id,fps:30,duration:54,keys:[{tick:12,before:v,delta:{x:.0001,y:0,z:0},scale:v,rotation:{x:0,y:0,z:0,w:1}}]}
  change(track)
  cue.holdTrack=await sha(bytesOf(track))+'.'+JSON.stringify(track)
  return {cue,doc}
}
test('空白作品的对调手别和不同帧率可读，换演员或提前交接后拒绝旧轨',async()=>{
  const {cue,doc}=await make()
  assert.equal((await readTrack(doc,cue)).giverHand,'Left')
  cue.giver='other'
  await assert.rejects(readTrack(doc,cue))
  cue.giver=synthetic.giver
  cue.frame--
  await assert.rejects(readTrack(doc,cue))
})
test('重算摘要也不能绕过重复帧、超量位移、越界、无效缩放和四元数校验',async()=>{
  for(const change of [t=>t.keys.push(t.keys[0]),t=>t.keys[0].delta.x=.011,t=>t.keys[0].tick=20,
    t=>t.keys[0].tick=-1,t=>t.keys[0].scale.x=0,t=>t.keys[0].rotation.w=0,t=>t.keys[0].rotation.w='1']){
    const {cue,doc}=await make(change)
    await assert.rejects(readTrack(doc,cue))
  }
})
for(const i of [0,1]){
  test('真实作品 '+i+' 只有确认才改，重开只变一条轨道，撤销重做逐字节一致',{skip:!base},async()=>{
    const {bytes,receipt,data}=await sample(base,i)
    const other=await sample(base,1-i)
    const session=await prepareHold(bytes,receipt,data)
    const info=session.preview()
    const ok={token:info.token,confirm:true}
    info.frames.length=0
    assert.equal(session.preview().frames.length,6)
    await assert.rejects(session.undo(bytes))
    await assert.rejects(session.commit(bytes,{token:info.token}))
    await assert.rejects(session.commit(bytes,{...ok,token:receipt.copy}))
    await assert.rejects(session.commit(other.bytes,ok))
    await assert.rejects(prepareHold(other.bytes,receipt,data))
    const out=await session.commit(bytes,ok)
    const before=await readPack(bytes),after=await readPack(out.bytes)
    const cue=after.doc.handoffs[0]
    const tape=await readTrack(after.doc,cue)
    assert.equal(cue.missOnPurpose,true)
    assert.deepEqual(tape.keys.map(x=>x.tick),[9,10,11,12,13,14])
    const partner=after.doc.actors.find(a=>a.id===cue.receiver)
    const old=partner.position.x
    partner.position.x+=.08
    await assert.rejects(readTrack(after.doc,cue))
    partner.position.x=old
    const grip=cue.receiverGripLocal.x
    cue.receiverGripLocal.x+=.001
    await assert.rejects(readTrack(after.doc,cue))
    cue.receiverGripLocal.x=grip
    delete cue.holdTrack
    assert.deepEqual(after.doc,before.doc)
    for(const [file,digest] of before.hashes)if(file!=='project.director')assert.equal(after.hashes.get(file),digest)
    await assert.rejects(session.undo(other.bytes))
    const orig=await session.undo(out.bytes)
    assert.deepEqual(orig,new Uint8Array(bytes))
    const redone=await session.redo(orig)
    assert.deepEqual(redone,out.bytes)
    const reopened=await prepareHold(orig,receipt,data)
    await assert.rejects(reopened.resume(other.bytes))
    assert.deepEqual(await reopened.resume(redone),out.bytes)
    out.bytes.fill(0)
    await assert.rejects(reopened.undo(out.bytes))
    assert.deepEqual(await reopened.undo(redone),orig)
    if(process.env.HOLD_HOST){
      const local=join(base,'holdtrack',process.env.HOLD_HOST)
      const native=await readPack(await readFile(join(local,i+'-saved.directorpack')))
      const signed=await readTrack(native.doc,native.doc.handoffs[0])
      assert.deepEqual(signed,tape)
      assert.deepEqual(new Uint8Array(await readFile(join(local,i+'.directorpack'))),redone)
    }
    if(process.env.HOLD_REVIEW){
      const local=join(base,'holdtrack',process.env.HOLD_REVIEW)
      for(const [suffix,file] of [['',redone],['-undo',orig],['-redo',redone]])
        assert.deepEqual(new Uint8Array(await readFile(join(local,i+suffix+'.directorpack'))),file)
    }
  })
  test('真实作品 '+i+' 交叉记录、缺面、未决帧间结果、超量误差都禁止批准',{skip:!base},async()=>{
    const {bytes,receipt,data}=await sample(base,i)
    const other=await sample(base,1-i)
    for(const key of Object.keys(data))await assert.rejects(prepareHold(bytes,receipt,{...data,[key]:other.data[key]}))
    for(const change of [m=>m.rows[4].closest.pop(),m=>m.intervals[8].flags++,m=>m.maxVertexErrorMm=.002,
      m=>m.fourHandsExact=false,m=>m.intervals.pop(),m=>m.rows[0].source='']){
      const m=JSON.parse(data.observed)
      change(m)
      const observed=bytesOf(m)
      await assert.rejects(prepareHold(bytes,{...receipt,observed:await sha(observed)},{...data,observed}))
    }
  })
}
