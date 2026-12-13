import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdirSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {auditionMix,auditionStems,cuesFor,triggerCues} from './interactive.js'
import {compose} from './scores.js'
import {parts,musicDuration,type Stereo} from './types.js'
import {wave} from './wav.js'

const channels=['left','right'] as const
function levels(p:Stereo,sr:number,start=0,end=p.left.length/sr){
  const from=Math.round(start*sr),to=Math.min(p.left.length,Math.round(end*sr))
  let sum=0,peak=0,first=Infinity
  for(const ch of channels)for(let i=from;i<to;i++){
    const v=p[ch][i]
    sum+=v*v;peak=Math.max(peak,Math.abs(v))
    if(Math.abs(v)>.0001&&i<first)first=i
  }
  return {peak,rmsDb:10*Math.log10(sum/Math.max(1,2*(to-from))),onsetMs:(first-from)*1000/sr}
}
function error(total:Stereo,...layers:Stereo[]){
  let delta=0
  for(const ch of channels)for(let i=0;i<total[ch].length;i++){
    let rest=total[ch][i]
    for(const layer of layers)rest-=layer[ch][i]
    delta=Math.max(delta,Math.abs(rest))
  }
  return delta
}
test('可重复触发，只有结算音效随命中或落空而变，尾部保留空间',()=>{
  const a=cuesFor('contact',30),b=cuesFor('miss',30)
  assert.deepEqual(a.slice(0,4),triggerCues('contact',1,2711))
  assert.deepEqual(a.slice(0,4).map(e=>e.time),[1,1.82,1.86,2.36])
  assert.deepEqual(a.filter(e=>e.kind!=='contact'),b.filter(e=>e.kind!=='miss'))
  assert.deepEqual(triggerCues('contact',9.625,343).map(e=>e.time),[9.625,10.445,10.485,10.985])
  assert.notEqual(a[8].time-a[4].time,a[4].time-a[0].time)
  for(const d of [0,.7,2.5,8,9,16,24,30]){
    for(const e of cuesFor('contact',d))assert.ok(e.time>=0&&e.time+e.duration<=d)
  }
  assert.throws(()=>triggerCues('miss',-1,2))
  assert.throws(()=>cuesFor('contact',Infinity))
})

test('四种试听模式共用同一时间轴，分轨相加还原完整混音，缓冲区可独立转移',()=>{
  const r=compose(false),events=cuesFor('contact',4),rate=16000,d=4.1234
  const before=JSON.stringify([r,events])
  const full=auditionMix(r,events,d,rate,{mode:'full'})
  const split=auditionStems(r,events,d,rate)
  assert.deepEqual(full.left,split.left)
  assert.deepEqual(full.right,split.right)
  assert.deepEqual(auditionMix(r,events,d,rate,{mode:'fx'}),split.sfx)
  assert.deepEqual(auditionMix(r,events,d,rate,{mode:'bgm'}),split.music)
  const dry=auditionMix(r,events,d,rate,{mode:'dry'})
  assert.deepEqual(dry,auditionMix(r,[],d,rate,{mode:'full'}))
  assert.ok(error(dry,split.music)>.01)
  assert.ok(error(full,split.music,split.sfx)<1e-6)
  const arrays=[split,split.music,split.sfx].flatMap(p=>[p.left,p.right])
  const n=Math.round(d*rate)
  assert.ok(arrays.every(a=>a.length===n&&a.byteOffset===0&&a.buffer.byteLength===4*n))
  assert.equal(new Set(arrays.map(a=>a.buffer)).size,6)
  const copy=structuredClone(split,{transfer:arrays.map(a=>a.buffer)})
  assert.ok(arrays.every(a=>a.length===0))
  assert.equal(copy.left.length,n)
  assert.equal(JSON.stringify([r,events]),before)
})

test('独听事件在绝对触发前无串音，分轨重加后时刻和音量保留',()=>{
  const rate=24000,d=4,r=compose(true)
  for(const result of ['contact','miss'] as const){
    const events=triggerCues(result,1,2711)
    const isolated=events.map(e=>{
      const fx=auditionMix(r,events,d,rate,{mode:'fx',fxKind:e.kind})
      assert.equal(levels(fx,rate,0,e.time).peak,0)
      const m=levels(fx,rate,e.time,e.time+e.duration)
      assert.ok(m.peak>.016&&m.onsetMs<50,e.kind+' '+JSON.stringify(m))
      assert.equal(levels(fx,rate,e.time+e.duration).peak,0)
      return fx
    })
    const fx=auditionMix(r,events,d,rate,{mode:'fx'})
    assert.ok(error(fx,...isolated)<1e-6)
    const muted=auditionMix(r,events,d,rate,{mode:'fx',fxKind:result==='miss'?'contact':'miss'})
    assert.equal(levels(muted,rate).peak,0)
  }
  const unknown=auditionMix(r,[{kind:'marker',time:1,seed:1,duration:1}],d,rate,{mode:'fx'})
  assert.equal(levels(unknown,rate).peak,0)
})

test('音乐声部独听不改变背景事件的定位，混音器同时保护多次叠招',()=>{
  const rate=12000,d=4,r=compose(false),events=triggerCues('contact',1,8734)
  const full=auditionStems(r,events,d,rate)
  const solo=parts.map(part=>auditionMix(r,events,d,rate,{mode:'bgm',part}))
  assert.ok(error(full.music,...solo)<1e-6)
  const quieter=auditionStems(r,events,d,rate,{musicDb:-9})
  assert.deepEqual(full.sfx,quieter.sfx)
  assert.ok(Math.abs(levels(quieter.music,rate).rmsDb-levels(full.music,rate).rmsDb+6)<.001)
  const overlapping=Array.from({length:4},(_,i)=>triggerCues('contact',1+i*.02,773+i)).flat()
  const hot=auditionStems(r,overlapping,d,rate,{sfxDb:16,musicDb:5})
  assert.ok(levels(hot,rate).peak<=.89001)
  assert.ok(error(hot,hot.music,hot.sfx)<1e-6)
})

// 可选复测，输出固定在本线 C 盘目录。常规测试没有落盘副作用。
if(process.env.MUSIC_INTERACTIVE_REPORT==='1')test('输出两首完整作品的命中、落空、分轨和实测',()=>{
  const root=join(homedir(),'Documents/SkillStudioDev/contrib/music/interactive')
  mkdirSync(root,{recursive:true})
  const rate=48000,rows=[]
  const solo=[]
  for(const outcome of ['contact','miss'] as const){
    const triggers=triggerCues(outcome,1,2711)
    for(const {kind,time,duration} of triggers){
      if(outcome==='miss'&&kind!=='miss')continue
      const single=auditionMix(compose(false),triggers,4,rate,{mode:'fx',fxKind:kind})
      const {onsetMs,peak,rmsDb}=levels(single,rate,time,time+duration)
      let last=0
      for(const ch of channels)last=Math.max(last,single[ch].findLastIndex(y=>Math.abs(y)>.0001))
      solo.push({kind,time,start:time+onsetMs/1000,end:last/rate,msAfterCue:onsetMs,peak,rmsDb})
      writeFileSync(join(root,'solo-'+kind+'.wav'),wave(single,rate))
    }
  }
  writeFileSync(join(root,'solo.json'),JSON.stringify(solo,null,2))
  for(const grounded of [false,true]){
    const r=compose(grounded),d=musicDuration(r),tag=grounded?'weight':'flow'
    const save=(stem:string,p:Stereo)=>writeFileSync(join(root,tag+'-'+stem+'.wav'),wave(p,rate))
    save('dry',auditionMix(r,[],d,rate,{mode:'dry'}))
    for(const result of ['contact','miss'] as const){
      const events=cuesFor(result,d),t=performance.now()
      const mix=auditionStems(r,events,d,rate)
      const ms=performance.now()-t
      const full=levels(mix,rate),bgm=levels(mix.music,rate),fx=levels(mix.sfx,rate)
      const sumError=error(mix,mix.music,mix.sfx)
      const windows=events.map(({kind,time,duration})=>{
        const stop=time+Math.min(duration,kind==='charge'?.8:.18)
        const music=levels(mix.music,rate,time,stop),sfx=levels(mix.sfx,rate,time,stop)
        return {kind,time,musicDb:music.rmsDb,sfxDb:sfx.rmsDb,diffDb:sfx.rmsDb-music.rmsDb}
      })
      assert.ok(sumError<1e-6&&full.peak<.9)
      for(const w of windows)if(w.kind==='release'||w.kind===result)assert.ok(w.diffDb>3)
      for(const [name,pcm] of [['full',mix],['bgm',mix.music],['fx',mix.sfx]] as const)save(result+'-'+name,pcm)
      writeFileSync(join(root,tag+'-'+result+'.music.json'),JSON.stringify({recipe:r,events},null,2))
      rows.push({tag,result,ms,full,bgm,fx,sumError,windows})
    }
  }
  writeFileSync(join(root,'metrics.json'),JSON.stringify({rate,rows},null,2))
})
