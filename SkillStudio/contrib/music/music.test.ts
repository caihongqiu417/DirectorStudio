import test from 'node:test'
import assert from 'node:assert/strict'
import {applyMusicProposal,designMusic,musicDuration,musicSchema,parts,planMusic,proposeMusic,renderMusic,wave,type MusicEvent,type Stereo} from './index.js'
import {examples} from './examples.js'

const base=designMusic('轻盈的三拍子，90 BPM')
const sr=16000
const cue=(kind:string,time=2):MusicEvent=>({kind,time,duration:.55,seed:813})
const level=(p:Stereo,t:number,d:number)=>{
  let sum=0
  for(const a of [p.left,p.right])for(let i=Math.round(t*sr);i<Math.round((t+d)*sr);i++)sum+=a[i]*a[i]
  return Math.sqrt(sum/(2*d*sr))
}
test('两份不同节拍和配器的独立乐谱可重新打开',()=>{
  const works=examples()
  assert.deepEqual(works.map(w=>musicDuration(w.recipe)),[24,30])
  assert.deepEqual(works.map(w=>w.recipe.layers.lead.instrument),['flute','horn'])
  for(const {recipe} of works){
    assert.deepEqual(musicSchema.parse(JSON.parse(JSON.stringify(recipe))),recipe)
    assert.ok(recipe.sections.every(s=>parts.every(p=>s.notes[p].length>0)))
  }
})
test('取消局部候选无需还原原谱，未点名声部和否定项不动',()=>{
  const before=JSON.stringify(base),expected=structuredClone(base)
  expected.sections[1].mix.drum=0
  expected.sections[2].mix.bow=.7
  assert.deepEqual(designMusic('第二段不要鼓，低音保留，尾声弦群轻一点，其余不变',base),expected)
  assert.equal(JSON.stringify(base),before)
  assert.deepEqual(designMusic('鼓别关掉，配乐减半但别动低音',base),{...base,master:base.master*.5})
  assert.deepEqual(designMusic('不要把主旋律换成圆号，整首节奏照旧',base),base)
  assert.deepEqual(designMusic('第二段拨弦降到 40%',base).sections[1].mix.pluck,.4)
  assert.deepEqual(designMusic('第3段主旋律减半',base).sections[2].mix.lead,.5)
  assert.deepEqual(designMusic('鼓不要静音，只把配乐减半',base),{...base,master:base.master*.5})
})
test('局部、续段、全曲参数和未知意图',()=>{
  assert.deepEqual(designMusic('第二段只留低音和鼓',base).sections[1].mix,{lead:0,pluck:0,bow:0,bass:1,drum:1,answer:0})
  const next=designMusic('再接一段，鼓轻一点',base)
  assert.equal(next.sections.length,4)
  assert.deepEqual(next.sections.slice(0,3),base.sections)
  assert.equal(next.sections[3].mix.drum,.7)
  assert.equal(next.loop.endBar,16)
  assert.deepEqual(designMusic('只循环第二段',base).loop,{startBar:4,endBar:8})
  assert.equal(designMusic('每分钟 108 拍，混响 24%，种子 453',base).seed,453)
  assert.equal(designMusic('主旋律改用圆号',base).layers.lead.instrument,'horn')
  for(const text of ['第九段鼓去掉','换成海浪','速度 220','第六小节关掉低音']){
    assert.deepEqual(planMusic(text,base),{recipe:base,unresolved:[text]})
  }
})
test('模型只改选段，结构越界与未知字段拒绝，模型失败回落到离线规则',async()=>{
  const proposal={changes:[{op:'phrase',section:'s2',layer:'lead',notes:[[0,66,1,.7],[1,69,1.5,.65]]}],unresolved:[]}
  const a=await proposeMusic('第二段只唱两个音',base,async req=>{
    assert.ok('properties' in req.schema)
    req.base.bpm=72
    return proposal
  },'s2')
  assert.equal(a.source,'model')
  assert.equal(a.recipe.bpm,base.bpm)
  assert.deepEqual(a.recipe.sections[1].notes.lead,proposal.changes[0].notes)
  assert.throws(()=>applyMusicProposal(base,proposal,'s3'))
  assert.throws(()=>applyMusicProposal(base,{...proposal,extra:1}))
  assert.throws(()=>applyMusicProposal(base,{...proposal,changes:[{...proposal.changes[0],notes:[[13,60,.7,.8]]}]}))
  const b=await proposeMusic('鼓减半',base,async()=>proposal,'s1')
  assert.equal(b.source,'rules')
  assert.equal(b.recipe.sections[0].mix.drum,.5*base.sections[0].mix.drum)
  assert.deepEqual((await proposeMusic('第三段关闭鼓',base,undefined,'s1')).recipe,base)
})
test('精确时长，有限立体声，跨次确定性，可开关所有轨',()=>{
  for(const rate of [8000,22050,44100,48000]){
    const n=Math.round(1.23456*rate)
    const p=renderMusic(base,[],1.23456,rate)
    assert.equal(p.left.length,n);assert.equal(p.right.length,n)
    assert.ok(p.left.some((x,i)=>x!==p.right[i]))
    for(const xs of [p.left,p.right])assert.ok(xs.every(x=>Number.isFinite(x)&&Math.abs(x)<.95))
    assert.equal(wave(p,rate).length,n*4+44)
  }
  const a=renderMusic(base,[cue('release')],3,sr)
  assert.deepEqual(renderMusic(JSON.parse(JSON.stringify(base)),[cue('release')],3,sr),a)
  assert.notDeepEqual(renderMusic({...base,seed:874},[cue('release')],3,sr).left[20],a.left[20])
  const muted=structuredClone(base)
  for(const p of parts)muted.layers[p].gain=0
  assert.ok(renderMusic(muted,[cue('charge')],3,sr).left.every(x=>x===0))
  assert.equal(renderMusic(base,[],0,sr).left.length,0)
  assert.throws(()=>renderMusic(base,[],NaN,sr))
  assert.throws(()=>renderMusic(base,[],1,0))
  assert.throws(()=>renderMusic(base,[cue('charge',Infinity)],1,sr))
})
test('同拍的命中与落空。回应结束恢复同一时间轴，叠加不抖动',()=>{
  const a=renderMusic(base,[],8,sr),contact=cue('contact')
  const hit=renderMusic(base,[contact],8,sr),miss=renderMusic(base,[cue('miss')],8,sr)
  assert.ok(level(hit,2,.1)<.75*level(a,2,.1))
  assert.ok(level(hit,2.28,.55)>1.25*level(miss,2.28,.55))
  assert.deepEqual(renderMusic(base,[contact,contact],8,sr),hit)
  assert.deepEqual(renderMusic(base,[cue('unknown')],8,sr),a)
  assert.deepEqual(renderMusic({...base,response:0},[contact, cue('charge')],8,sr),a)
  assert.deepEqual(hit.left.slice(0,sr),miss.left.slice(0,sr))
  assert.ok(hit.right.slice(7*sr).every((x,i)=>Math.abs(x-miss.right[7*sr+i])<.0001))
})
test('跨循环连续，非零起点只回到选区，跨界不截断尾音',()=>{
  for(const startBar of [0,1]){
    const r={...base,loop:{startBar,endBar:2}}
    const d=musicDuration(r),cycle=(2-startBar)*2
    const pcm=renderMusic(r,[],d+cycle*3,sr)
    for(const a of [pcm.left,pcm.right]){
      const i=(d+cycle)*sr
      assert.ok(Math.abs(a[i]-a[i-1])<.045)
      let sum=0
      for(let j=i;j<i+cycle*sr;j++)sum+=(a[j]-a[j+cycle*sr])**2
      assert.ok(Math.sqrt(sum/(cycle*sr))<.0001)
    }
  }
})
test('区间、音高、编号以及未授权的模型操作校验',()=>{
  assert.throws(()=>musicSchema.parse({...base,sections:[base.sections[0],base.sections[0]]}))
  assert.throws(()=>musicSchema.parse({...base,loop:{startBar:0,endBar:20}}))
  assert.throws(()=>applyMusicProposal(base,{changes:[{op:'eval',body:'x'}],unresolved:[]}))
})

test('按当前乐器选轨，事件范围不改常态配器',()=>{
  const local=designMusic('第二段钢琴静音',base)
  assert.equal(local.sections[1].mix.answer,0)
  assert.equal(local.sections[1].mix.pluck,1)
  const changed=designMusic('蓄力时弦乐加强，落空时低音减半，命中后应答轻一点，出手时鼓静音',base)
  assert.deepEqual(changed,{...base,eventMix:{charge:{bow:1.27},miss:{bass:.5},contact:{answer:.7},release:{drum:0}}})
  assert.deepEqual(renderMusic(changed,[],3,sr),renderMusic(base,[],3,sr))
  const miss=[cue('miss')]
  assert.ok(level(renderMusic(changed,miss,3,sr),2.06,.4)<level(renderMusic(base,miss,3,sr),2.06,.4))
})

test('同一四拍底谱换节奏、情绪或用途。音高节拍与选区各自生效',()=>{
  const swing=designMusic('闲聊用的摇摆乐，放松一点')
  const shuffle=designMusic('交谈用的布鲁斯，惬意一点')
  assert.equal(swing.bpm,shuffle.bpm)
  assert.equal(swing.seed,shuffle.seed)
  assert.equal(musicDuration(swing),musicDuration(shuffle))
  for(const p of ['lead','bow','answer'] as const){
    assert.notDeepEqual(swing.sections[0].notes[p],shuffle.sections[0].notes[p])
  }
  assert.notDeepEqual(swing.sections[0].notes.bass,shuffle.sections[0].notes.bass)
  const restrained=designMusic('对话里伴奏小声些',swing)
  assert.deepEqual(restrained.sections,swing.sections)
  assert.equal(restrained.master,swing.master*.7)
  const bridge=designMusic('第二段改成室内乐',swing)
  assert.deepEqual(bridge.sections[0],swing.sections[0])
  assert.deepEqual(bridge.sections[2],swing.sections[2])
  assert.equal(bridge.sections[1].notes.drum.length,0)
  assert.deepEqual(bridge.layers,swing.layers)
  const lonely=designMusic('寂寞的爵士，配合独白')
  assert.notDeepEqual(lonely.sections[0].notes.lead,swing.sections[0].notes.lead)
  assert.deepEqual(designMusic('别换成摇滚',swing),swing)
})
