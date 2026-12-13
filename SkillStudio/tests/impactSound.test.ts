// node --import tsx --test tests/impactSound.test.ts，IMPACT_SOUND_OUT 可指定试听和工程输出目录。
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {Sound,playCues} from '../app/audio.js'
import {compose,renderTrack,type Soundtrack} from '../app/soundtrack.js'
import {strikeCue,strikePcm} from '../app/impactSound.js'
import {createStrike} from '../sdk/fighter.js'
import {Session,createSkill,emptyProject,modify,pt,type Project} from '../sdk/document.js'
import {createRuntime} from '../sdk/runtime.js'
import {buildSequence} from '../sdk/kit.js'
import {wav} from '../contrib/mixlab/index.js'
import type {Contact,Skill} from '../sdk/model.js'

const rate=48000,out=process.env.IMPACT_SOUND_OUT
if(out)mkdirSync(out,{recursive:true})
const track:Soundtrack={music:'',sfx:'',mix:'',sfxOn:true,musicOn:false}
const expression=(weight:number,amplitude=1):NonNullable<Skill['expression']>=>({weight,amplitude,shade:'light'})
const hit=(time:number,shot=0):Contact=>({time,shot,target:2,immune:false,pos:pt(0,0)})
const rms=(x:Float32Array)=>Math.sqrt(x.reduce((p,v)=>p+v*v,0)/x.length)

// 仅替代设备时钟、节点和求和器。调度、音源采样、音量和缓存均调用生产代码。
function clock(now=0){
  const starts:number[]=[],offsets:number[]=[]
  const pcm=new Float32Array(2*rate)
  let stops=0
  const ctx={
    sampleRate:rate,currentTime:now,
    createBuffer(n:number,length:number,hz:number){
      const channels=Array.from({length:n},()=>new Float32Array(length))
      return {sampleRate:hz,getChannelData:(c:number)=>channels[c]}
    },
    createGain:()=>({gain:{value:1},connect(){},disconnect(){}}),
    createBufferSource(){
      let gain={value:1}
      return {
        buffer:undefined as AudioBuffer|undefined,playbackRate:{value:1},
        connect(node:GainNode){gain=node.gain},stop(){stops++},
        start(t:number,offset=0){
          const at=Math.round(t*rate)
          starts.push(at);offsets.push(offset)
          if(this.buffer?.sampleRate!==rate)return
          const x=this.buffer.getChannelData(0)
          for(let j=0;j<x.length&&at+j<pcm.length;j++)pcm[at+j]+=x[j]*gain.value
        }
      }
    }
  } as unknown as AudioContext
  const sound=new Sound()
  sound.ctx=ctx;sound.bus=ctx.createGain()
  return {ctx,sound,starts,offsets,pcm,stops:()=>stops}
}
function run(s:Skill,contacts:Contact[],windows:number[][],preview=false){
  const x=clock(preview?1:0),frame={contacts,shots:[],statuses:[]}
  for(const [from,to] of windows){
    if(preview)x.sound.cue(s,frame,from,to)
    else playCues(x.ctx,x.sound.bus!,s,frame,from,to,to)
  }
  return x
}

test('预览和导出同帧两个主接触，拆窗、回拖和静音不串声',()=>{
  const a=hit(1.001),b=hit(1.025,1),wide=[[1,1+1/30]]
  const invalid=[{...a,target:-1},{...a,target:0},{...a,immune:true},{...a,secondary:true,time:1.012}]
  for(const s of [createStrike('basic'),{...createSkill(),count:1}]){
    const two=run(s,[a,b],wide),one=run(s,[a],wide)
    assert.deepEqual(two.starts,[48048,49200])
    assert.equal(two.pcm.findIndex(v=>v!==0),48048)
    assert.equal(two.pcm.findIndex((v,i)=>Math.abs(v-one.pcm[i])>1/(64*32768)),49200)
    assert.deepEqual(two.pcm,run(s,[a,...invalid,b],wide,true).pcm)
    assert.deepEqual(two.pcm,run(s,[a,b],[[1,1.015],[1.015,1+1/30]]).pcm)
    assert.deepEqual(run(s,invalid,wide).starts,[])
    assert.deepEqual(run(s,[hit(1),hit(1+1/30)],wide).starts,[49600])
    assert.deepEqual(run(s,[a,b],[[1.04,1]]).starts,[])
    assert.deepEqual(run({...s,sound:'off'},[a,b],wide).starts,[])
    assert.deepEqual(run({...s,volume:0},[a,b],wide).starts,[])
  }
})

test('力度移动低频重心，旧工程中性，幅度、颜色和特效开关独立',()=>{
  const rows=[]
  for(const s of [createStrike('basic'),createStrike('heavy'),{...createSkill(),count:1}]){
    const cue=strikeCue(s,'contact',s.release)
    const data=(weight:number)=>strikePcm({...s,expression:expression(weight)},cue,rate)
    const light=data(.4),normal=data(1),heavy=data(1.8)
    assert.deepEqual(normal,strikePcm({...s,expression:undefined},cue,rate))
    assert.deepEqual(normal,strikePcm({...s,impact:false,expression:{...expression(1,1.8),shade:'ink'}},cue,rate))
    const measure=(x:Float32Array)=>{
      let low=0,power=0,band=0,peak=0
      for(const v of x.subarray(0,rate*.16)){
        low+=(v-low)*(1-Math.exp(-2*Math.PI*125/rate))
        power+=v*v;band+=low*low;peak=Math.max(peak,Math.abs(v))
      }
      return {bassRatio:Math.sqrt(band/power),peak,rms:rms(x)}
    }
    const [lo,mid,hi]=[light,normal,heavy].map(measure)
    assert.ok(hi.bassRatio>lo.bassRatio+.1)
    assert.ok(hi.peak<.8&&lo.peak<.8&&mid.peak>.22)
    assert.ok(hi.rms<lo.rms*1.5)
    assert.ok(rms(normal.subarray(0,2400))>rms(normal.subarray(7200))*2)
    rows.push({type:s.melee?.kind??'skill',lo,mid,hi})
  }
  if(out)writeFileSync(join(out,'bands.json'),JSON.stringify(rows,null,2))
})

test('空工程编辑、内核命中与换位落空、编曲通路、回拖和重开',async()=>{
  const engine=await createRuntime(readFileSync(new URL('../public/runtime.wasm',import.meta.url)))
  const session=new Session(emptyProject()),s=createStrike('basic')
  const [a,b]=session.accepted.actors
  session.propose({...session.accepted,skills:[s],actors:[a,{...b,pos:pt(a.pos.x+1.4,0)}]})
  session.accept()
  const sequence=(p:Project)=>buildSequence(engine,p.skills,s.id,p.actors,()=>({origins:[{...a.pos,y:1}],aim:p.aim}))
  const render=(p:Project,t=track)=>compose(t,sequence(p),2,rate).left
  const base=render(session.accepted)
  const reel=new Float32Array(8*rate)
  for(const [i,w] of [.4,1,1.8].entries()){
    session.propose(modify(session.accepted,s.id,{expression:expression(w)}))
    const x=render(session.current)
    if(w===1)assert.deepEqual(base,x)
    else assert.ok(x.some((v,j)=>v!==base[j]))
    reel.set(x,i*2*rate)
    if(i===2)session.accept()
    else session.cancel()
  }
  const saved=JSON.stringify(session.accepted)
  if(out)writeFileSync(join(out,'basic.skillproject'),saved)
  const reopened=new Session(JSON.parse(saved)).accepted,seq=sequence(reopened)
  const contacts=seq.casts[0].contacts
  assert.equal(contacts[0].target,b.id)
  const frames=Array.from({length:60},(_,i)=>[i/30,(i+1)/30])
  const dry=run(reopened.skills[0],contacts,frames)
  const air=run(reopened.skills[0],[],frames)
  const at=Math.round(contacts[0].time*rate)
  assert.equal(dry.pcm.findIndex((v,i)=>v!==air.pcm[i]),at)
  const composed=render(reopened)
  assert.deepEqual(composed,reel.slice(4*rate,6*rate))
  session.propose({...reopened,actors:[a,{...b,pos:pt(a.pos.x+6,0)}]})
  const miss=render(session.current)
  assert.equal(composed.findIndex((v,i)=>v!==miss[i]),at)
  assert.ok(rms(miss)>0&&rms(miss)<rms(composed))
  reel.set(miss,6*rate)
  if(out)writeFileSync(join(out,'weight-hit-miss.wav'),wav({left:reel,right:reel},rate))
  session.cancel()
  assert.ok(render(reopened,{...track,sfxOn:false}).every(v=>v===0))
  assert.deepEqual(render(reopened,{...track,mix:'命中静音'}),miss)
  const x=clock()
  x.sound.arranged(track,seq,.6,1)
  x.sound.arranged(track,seq,.54,1)
  assert.deepEqual(x.offsets,[.6,.54])
  assert.equal(x.stops(),1)
  assert.deepEqual(renderTrack(x.ctx,track,seq,2).getChannelData(0),compose(track,seq,2,24000).left)
  assert.equal(JSON.stringify(reopened),saved)
})

test('编曲按真实接触秒定位，打空和免疫不补撞击，近身及远程保留不同声部',async()=>{
  const engine=await createRuntime(readFileSync(new URL('../public/runtime.wasm',import.meta.url)))
  const scene=emptyProject(),reel=new Float32Array(6*rate)
  const skills=[createStrike('heavy'),{...createSkill(),count:1},createStrike('rising')]
  for(const [index,s] of skills.entries()){
    const seq=buildSequence(engine,[s],s.id,scene.actors,()=>({origins:[{...scene.actors[0].pos,y:1}],aim:scene.aim}))
    const a=hit(1.001),b=hit(1.025)
    const render=(contacts:Contact[],mix='')=>compose({...track,mix},
      {...seq,casts:[{...seq.casts[0],contacts,span:2}]},2,rate).left
    const one=render([a]),two=render([a,b])
    assert.equal(two.findIndex((v,i)=>v!==one[i]),49200)
    assert.deepEqual(two,render([a,{...a,secondary:true,time:1.012},b]))
    assert.deepEqual(render([{...a,immune:true}]),render([a],'命中静音'))
    assert.deepEqual(render([a,b],'音效静音'),new Float32Array(rate*2))
    const natural=run(s,[hit(s.melee?s.release:1.17)],[[0,2]])
    assert.ok(natural.pcm.every(v=>Number.isFinite(v)&&Math.abs(v)<.99))
    assert.ok(rms(natural.pcm.subarray(0,Math.round(rate*s.release)))>.001)
    reel.set(natural.pcm,index*rate*2)
  }
  if(out)writeFileSync(join(out,'heavy-ranged-rising.wav'),wav({left:reel,right:reel},rate))
})
