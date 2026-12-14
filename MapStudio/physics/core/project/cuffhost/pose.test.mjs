import test from 'node:test'
import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {readPack,bytesOf} from '../pack.mjs'
import {prepare} from './index.mjs'

const home=process.env.SWIVEL_HOME
const real=(name,fn)=>test(name,{skip:!home},fn)
async function sample(i){
  const pack=await readFile(join(home,'clavicle/host-3ger8pzi',i+'.directorpack'))
  const data=await readFile(join(home,'cufffit/residual-hwwfbu9h',i+'.twist.json'))
  return {pack,data,plan:JSON.parse(data)}
}
real('两件真实退手姿势逐字匹配重排副本，交接和道具不变',async()=>{
  for(const i of [0,1]){
    const {pack,data}=await sample(i)
    const result=await prepare(pack,data)
    assert.deepEqual(Buffer.from(result.bytes),await readFile(join(home,'cuffhost/host-m9ty0g_f',i+'.directorpack')))
    const a=(await readPack(pack)).doc,b=(await readPack(result.bytes)).doc
    assert(result.changed.every(t=>t>a.handoffs[0].frame))
    delete a.handoffs[0].holdTrack
    delete b.handoffs[0].holdTrack
    assert.deepEqual(a,b)
    await assert.rejects(prepare(result.bytes,data),/过期/)
  }
})
real('拒绝换件、错帧、交接帧和超过一度的轴转',async()=>{
  const {pack,plan}=await sample(0)
  await assert.rejects(prepare(pack,(await sample(1)).data),/过期/)
  for(const [t,edit,reason] of [[0,{tick:2},/帧序/],[24,{forearmRadians:.002},/退手/],
    [29,{upperRadians:.02},/超出/],[29,{upperRadians:null},/超出/]]){
    const bad=structuredClone(plan)
    Object.assign(bad.frames[t],edit)
    await assert.rejects(prepare(pack,bytesOf(bad)),reason)
  }
})
