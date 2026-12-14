import test from 'node:test'
import assert from 'node:assert/strict'
import {opposed} from './index.mjs'
import {verified} from './load.mjs'

const vec=(x=0,y=0,z=0)=>({x,y,z})
const cue=()=>({separateGrips:true,gripLocal:vec(-1,2,3),receiverGripLocal:vec(-1,-1,7),
  giverGripNormal:vec(),receiverGripNormal:vec(),extra:'保留'})
test('不同尺度、反向与换位使用同一握点轴，原件保持不动',()=>{
  const a=cue(),b=opposed(a)
  assert.deepEqual(a,cue())
  assert.equal(b.extra,a.extra)
  assert.equal(b.giverGripNormal.y,.6)
  assert.equal(b.receiverGripNormal.z,.8)
  const swap={...a,receiverGripLocal:a.gripLocal,gripLocal:a.receiverGripLocal}
  assert.equal(opposed(swap).giverGripNormal.y,-.6)
  for(const k of ['receiverGripLocal','gripLocal'])for(const d in swap[k])swap[k][d]*=10
  assert.equal(opposed(swap).giverGripNormal.y,-.6)
})
test('拒绝覆盖插槽、已有握面或无法区分的握点',()=>{
  for(const patch of [{receiverPalmSocket:'p'},{giverThumbSocket:'t'},{receiverIndexSocket:'i'},
    {receiverGripNormal:vec(0,1,0)},{separateGrips:false},{gripLocal:cue().receiverGripLocal},
    {gripLocal:vec(NaN)}])assert.throws(()=>opposed({...cue(),...patch}))
})
test('重建三份实排，核对保存、取样、相交、道具偏移与六片播放',{skip:!process.env.SWIVEL_HOME},async()=>{
  const rows=[]
  for await(const j of verified(process.env.SWIVEL_HOME)){
    rows.push([j.before.frames.length,j.after.frames.length,j.before.intervals.length,j.after.intervals.length,
      j.after.unresolved,Math.round(j.propMm*100)])
    if(j.mode==='axis')assert(j.after.hands.every((h,i)=>h.bendDeg>j.before.hands[i].bendDeg))
    else assert(j.after.hands.some(h=>h.bendDeg>160))
  }
  assert.deepEqual(rows,[[0,0,3,0,0,0],[34,15,35,24,0,2054],[56,43,57,52,47,2031]])
})
