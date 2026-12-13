import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createRuntime} from '../../sdk/runtime.js'
import {actorAt,createSkill,pt} from '../../sdk/document.js'
import {buildSequence} from '../../sdk/kit.js'
import type {Skill} from '../../sdk/model.js'
import {audition,editExample} from './example.js'
import {designMix,eventsFromSequence,mixStems,mixTimeline,planMix,wav,type MixEvent} from './index.js'

const runtime=await createRuntime(await readFile(new URL('../../public/runtime.wasm',import.meta.url)))
const {hit,miss}=editExample()
const cue=(time:number,kind='contact'):MixEvent=>({kind,time,seed:5,duration:.6})
const fill=(v:number,n=48000)=>new Float32Array(n).fill(v)
const near=(a:number,b:number,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,a+' differs from '+b)

test('实际施放，用接触的连续秒数，换位移除被动与命中',()=>{
  const sequence=audition(hit,runtime),snapshot=structuredClone(sequence.casts)
  const events=eventsFromSequence(sequence)
  assert.deepEqual(events,eventsFromSequence(sequence.casts))
  assert.deepEqual(events.filter(e=>e.kind==='contact').map(e=>e.time),
    sequence.casts.flatMap(c=>c.contacts.map(e=>c.start+e.time)))
  assert.deepEqual(events.filter(e=>e.kind==='release').map(e=>e.time),[.625,1,1.315])
  assert.equal(events.filter(e=>e.kind==='miss').length,0)
  assert.equal(new Set(events.map(e=>e.seed)).size,events.length)
  assert.deepEqual(sequence.casts,snapshot)
  const other=eventsFromSequence(audition(miss,runtime))
  assert.deepEqual(other.map(e=>e.kind),['charge','release','miss','release','miss'])
  assert.ok(other.every(e=>e.skillId===hit.skills[0].id))
  assert.deepEqual(other.filter(e=>e.kind==='release').map(e=>e.seed),
    events.filter(e=>e.kind==='release'&&e.skillId==='rise').map(e=>e.seed))
  assert.deepEqual(eventsFromSequence([]),[])
})

test('免疫、地面、扩散与未达层数不产生虚假声音',()=>{
  const a=hit.actors[0],b={...hit.actors[1],immune:true},c=actorAt(45,'ranger',1,0,2)
  const run=(props:Partial<Skill>,actors=[a,b])=>eventsFromSequence(audition({...hit,actors,
    skills:[{...hit.skills[0],count:1,...props},hit.skills[1]]},runtime))
  const immune=run({})
  assert.deepEqual(immune.map(e=>e.kind),['charge','release'])
  const secondary=run({},[a,b,c])
  assert.deepEqual(secondary.filter(e=>e.kind==='contact'&&e.skillId==='rise').map(e=>e.target),[45])
  assert.ok(secondary.some(e=>e.skillId==='echo'))
  const cluster=run({link:undefined},[a,c,{...b,immune:false}])
  assert.equal(cluster.filter(e=>e.kind==='contact').length,1)
  const ground=run({pattern:'flight',target:'ground',path:'line',area:0})
  assert.deepEqual(ground.map(e=>e.kind),['charge','release','flight'])
  const noHit=run({pattern:'flight',target:'enemy',area:0},[a])
  assert.deepEqual(noHit.map(e=>e.kind),['charge','release'])
  const active=run({stacks:2,link:{next:'echo',when:'active',wait:0,passive:true}},[a,c])
  assert.ok(active.every(e=>e.skillId==='rise'))
  assert.equal(run({volume:0}).length,0)
  assert.equal(run({sound:'off'}).length,0)
})

test('行为层遵守 SDK 已解析的目标与时间，等待不发声',()=>{
  const skills=['a','b','c'].map(id=>createSkill(id,id))
  const seq=buildSequence(runtime,skills,'a',hit.actors,()=>({aim:pt(1,2),origins:[]}),
    [{from:'a',to:'b',wait:0,passive:true,when:'finish'},{from:'b',to:'c',wait:0,passive:true,when:'finish'}],
    {a:{kind:'delay',duration:.57},b:{kind:'dash',duration:.25,distance:2,height:0},
     c:{kind:'shield',duration:.9}})
  assert.deepEqual(eventsFromSequence(seq).map(e=>[e.kind,e.time,e.duration]),[['dash',.57,.25],['shield',.57+.25,.9]])
  assert.deepEqual(eventsFromSequence([{...seq.casts[1],targets:[]}]),[])
})

test('联动限幅保留声像，零时刻起音，过载前后可重复定位',()=>{
  const music={left:fill(0),right:fill(0)}
  music.left[31115]=3
  music.right[31115]=-1.5
  const input={duration:1,music,mix:{musicDb:0},events:[{...cue(0),pan:-1}],sfx:[Float32Array.of(.5)]}
  const a=mixTimeline(input)
  near(a.left[0],.5)
  near(a.right[0],0)
  near(a.left[31115],.89)
  near(a.right[31115],-.445)
  assert.deepEqual(mixTimeline({...input,start:.63,length:.04}).left,a.left.slice(30240,32160))
  assert.equal(music.left[31115],3)
  assert.deepEqual(mixTimeline({...input,start:1.5}).left,new Float32Array(0))
})

test('只让实际出声的音效触发音乐让位，左右声道同倍率，精准还原',()=>{
  const input={duration:1,events:[cue(.3)],music:{left:fill(.12),right:fill(-.06)},sfx:[fill(.25,2400)],
    mix:{duckDb:12,musicDb:0}}
  const a=mixStems(input)
  near(a.music.left[0],.12)
  near(a.music.left[14400],.12*10**(-12/20))
  near(a.music.right[14400],-.06*10**(-12/20))
  near(a.music.left[30000],.12)
  const base=mixTimeline({...input,mix:{...input.mix,muted:['sfx']}})
  assert.deepEqual(base,input.music)
  assert.deepEqual(mixTimeline({...input,sfx:[fill(0)]}),input.music)
  assert.deepEqual(mixTimeline({...input,mix:{...input.mix,muted:['contact']}}),input.music)
  assert.deepEqual(mixTimeline({...input,mix:{...input.mix,solo:'contact'}}),a.sfx)
  near(mixStems({...input,mix:{...input.mix,duckKinds:['release']}}).music.left[14400],.12)
  for(const ch of ['left','right'] as const)for(let i=0;i<a.left.length;i++)
    near(a[ch][i],a.sfx[ch][i]+a.music[ch][i])
})

test('跨采样率随机拖动与全段逐样本相等，覆盖叠音、限幅、边缘淡化',()=>{
  let seed=7439
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  for(const sampleRate of [8000,44100,48000,96000]){
    const events=Array.from({length:32},(_,i)=>({...cue(i%2?rand()*1.3:.375,i%3?'release':'contact'),pan:rand()*2-1}))
    const wave=Float32Array.from({length:Math.round(.4*sampleRate)},()=>6*rand()-3)
    const input={sampleRate,duration:1.4,events,sfx:()=>wave,
      music:{left:fill(.28,2*sampleRate),right:fill(-.24,2*sampleRate)},mix:{fadeMs:8}}
    const all=mixTimeline(input)
    assert.deepEqual(all,mixTimeline(input))
    for(const ch of [all.left,all.right]){
      assert.ok(ch.every(v=>Math.abs(v)<=.890001))
      near(ch[0],0)
      near(ch.at(-1)!,0)
    }
    for(let k=0;k<12;k++){
      const j=Math.floor(rand()*all.left.length),n=1+Math.floor(8000*rand())
      const window=mixTimeline({...input,start:j/sampleRate,length:n/sampleRate})
      for(const ch of ['left','right'] as const)assert.deepEqual(window[ch],all[ch].slice(j,j+n))
    }
  }
})

test('文本生成独立候选，支持分轨、百分比、相对与绝对电平、撤销预览',()=>{
  const base=designMix('音乐调到 50%，命中提高 2 分贝，关掉飞行声')
  const prior=structuredClone(base)
  const next=planMix('打开飞行声，音乐小一点，命中时音乐让位 10 dB，音效设为 -2dB，谈谈天气',base)
  assert.deepEqual(prior,base)
  near(next.mix.musicDb,20*Math.log10(.5)-3)
  assert.equal(next.mix.sfxDb,-2)
  assert.equal(next.mix.gainsDb.contact,2)
  assert.deepEqual(next.mix.muted,[])
  assert.equal(next.mix.duckDb,10)
  assert.deepEqual(next.mix.duckKinds,['contact'])
  assert.deepEqual(next.unresolved,['谈谈天气'])
  assert.equal(designMix('只听伴奏').solo,'music')
  assert.deepEqual(designMix('关闭音乐让位，音乐不变',base),{...base,ducking:false})
  for(const text of ['别把接触静音，伴奏降 3 分贝','音乐降低 3 dB 但别动命中','配乐小一点，飞行保持静音'])
    assert.deepEqual(designMix(text,base),{...base,musicDb:base.musicDb-3})
})

test('WAV 双声道交错 PCM16，每声道帧数正确，拒绝损坏输入',()=>{
  const raw=wav({left:Float32Array.of(.5,0),right:Float32Array.of(0,-.5)},48000)
  const v=new DataView(raw.buffer)
  assert.equal(v.getUint16(22,true),2)
  assert.equal(v.getUint32(24,true),48000)
  assert.equal(v.getUint32(40,true),8)
  assert.equal(v.getInt16(44,true),16384)
  assert.equal(v.getInt16(50,true),-16383)
  assert.throws(()=>mixTimeline({duration:1,sampleRate:0}))
  assert.throws(()=>mixTimeline({duration:NaN}))
  assert.throws(()=>mixTimeline({duration:1,events:[cue(0)],sfx:[Float32Array.of(NaN)]}))
  assert.throws(()=>mixTimeline({duration:1,music:{left:fill(.2),right:fill(.3,3)}}))
})
