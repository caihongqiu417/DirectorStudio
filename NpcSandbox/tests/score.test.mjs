import {test} from 'node:test'
import assert from 'node:assert/strict'
import {score} from '../app/score.mjs'
import {mix} from '../app/audio.mjs'
import {bindReports,choreograph} from '../sdk/director.mjs'

const take={genre:'fantasy',preview:'hero',fps:30,frames:90,
  cast:['p','q','r','s'].map(id=>({id})),
  cues:[{frame:0,frames:90,action:'skill',actor:'r',target:'s',skill:'echo',
    director:{kind:'cast',release:.8,arrival:1.4,leap:false,down:true}}]}
const render=t=>score(t,{music:false})
const sample=t=>Math.round(t*24000)
function difference(a,b,start){
  let energy=0
  for(let i=start;i<start+1200;i++)energy+=(a[i]-b[i])**2
  return Math.sqrt(energy/1200)
}

test('腾空、落地跟随演员轨迹，换帧率重放逐样本一致',()=>{
  const leap=structuredClone(take)
  leap.cues[0].director.leap=true
  const {poses,a}=choreograph(leap,0)
  const step=poses[a].step
  const lift=sample(-step.takeoffAge),land=sample(-step.landingAge)
  const jump=render(leap),flat=render(take)
  assert.deepEqual(jump.subarray(0,lift),flat.subarray(0,lift))
  assert.ok(difference(jump,flat,lift)>.02)
  assert.ok(difference(jump,flat,land)>.04)
  leap.frames=leap.cues[0].frames=72
  leap.fps=24
  assert.deepEqual(jump,render(leap))
})

test('宿主接触前没有受击声，取消命中同步取消击倒落地',()=>{
  const report={index:0,actor:'r',target:'s',skill:'echo',releaseFrame:24}
  const event=(result,contactFrame)=>bindReports(take,[{...report,result,contactFrame}])
  const hit=event('hit',42),unknown=render(take),impact=render(hit),block=render(event('block',42))
  const contact=42*800
  assert.deepEqual(unknown.subarray(0,contact),impact.subarray(0,contact))
  assert.ok(difference(impact,unknown,contact)>.08)
  assert.ok(difference(impact,block,contact)>.06)
  const {poses,b}=choreograph(hit,0)
  const land=sample(-poses[b].step.landingAge)
  assert.ok(difference(impact,unknown,land)>.05)
  const miss=event('miss')
  miss.cues[0].director.down=false
  assert.deepEqual(render(miss),render(event('miss')))
})

test('战斗配乐可独立重放，对白期间混音保留干声并压低背景',()=>{
  const bed=mix(take)
  assert.deepEqual(bed,mix(take))
  assert.ok(bed.every(x=>Math.abs(x)<1))
  const voice=structuredClone(take)
  voice.cues[0].pcm=Buffer.alloc(96000,Buffer.from([0,32])).toString('base64')
  const full=mix(voice)
  for(let i=0;i<48000;i++)assert.ok(Math.abs(full[i]-.25-.52*bed[i])<1e-7)
})
