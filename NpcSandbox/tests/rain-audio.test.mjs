import test from 'node:test'
import assert from 'node:assert/strict'
import {score} from '../app/score.mjs'
import {mix} from '../app/audio.mjs'

const take={preview:'hero',weather:'rain',fps:30,frames:120,
  cues:[{frame:0,frames:120,action:'speak'}]}
const rms=x=>Math.sqrt(x.reduce((sum,v)=>sum+v*v,0)/x.length)

test('雨水声贯穿镜头，变帧率复拍逐样本一致，首尾淡变',()=>{
  const bed=score(take,{music:false})
  const cuts=[0,1,2,3].map(i=>({frame:24*i,frames:24,action:'speak'}))
  assert.deepEqual(bed,score({...take,fps:24,frames:96,cues:cuts},{music:false}))
  assert.ok(rms(bed)>.002&&rms(bed)<.005)
  assert.ok(rms(bed.subarray(0,240))<.001)
  assert.ok(rms(bed.subarray(-240))<.001)
  const dry=score({...take,weather:undefined},{music:false})
  assert.notDeepEqual(bed,dry)
  assert.deepEqual(dry,score({...take,weather:'clear'},{music:false}))
})

test('雨景沿用对白压低环境声，关音效后配乐及对白与旧片一致',()=>{
  const pcm=Buffer.alloc(48000)
  for(let i=0;i<24000;i++)pcm.writeInt16LE(Math.round(4000*Math.sin(i*.056)),2*i)
  const cue={frame:30,frames:30,action:'speak',pcm:pcm.toString('base64')}
  const voiced={...take,cues:[cue]}
  const speech=mix(voiced,{music:false,effects:false})
  const bed=mix(take,{music:false})
  const full=mix(voiced,{music:false})
  for(let i=24000;i<48000;i++)assert.ok(Math.abs(full[i]-speech[i]-.52*bed[i])<1e-7)
  assert.deepEqual(mix(voiced,{effects:false}),mix({...voiced,weather:undefined},{effects:false}))
})
