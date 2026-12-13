import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {score} from '../app/score.mjs'
import {mix} from '../app/audio.mjs'
import {driveContacts} from '../sdk/director.mjs'

const out=process.env.NPC_OUT||join(tmpdir(),'NpcSorcery','audio')
mkdirSync(out,{recursive:true})
const hz=24000,sample=t=>Math.round(t*hz)
function write(name,a){
  const b=Buffer.alloc(44+a.length*2)
  b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8)
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22)
  b.writeUInt32LE(hz,24);b.writeUInt32LE(hz*2,28);b.writeUInt16LE(2,32)
  b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(a.length*2,40)
  for(let i=0;i<a.length;i++)b.writeInt16LE(Math.round(Math.min(1,Math.max(-1,a[i]))*32767),44+i*2)
  writeFileSync(join(out,name+'.wav'),b)
}
const original=JSON.parse(readFileSync(new URL('../examples/moonlight.take.json',import.meta.url)))
const beats=[
  ['ready',.8,1,'unknown'],['charge',1.14,2.12,'unknown'],['evade',.5,.82,'miss'],
  ['cast',17/30,23/30,'block'],['drive',.58,1.05,'unknown'],['impact',.64,1.05,'hit']
]
const take=process.argv[2]?JSON.parse(readFileSync(process.argv[2])):
  {...original,cues:original.cues.map((c,i)=>{
    const [kind,release,arrival,result]=beats[i]
    return {...c,director:{kind,release,arrival,result}}
  })}
const begin=performance.now(),raw=score(take),ms=performance.now()-begin
assert.equal(raw.length,sample(take.frames/take.fps))
assert.equal(Math.abs(raw[0]),0)
assert.equal(Math.abs(raw.at(-1)),0)
assert.deepEqual(raw,score(take))
assert.ok(raw.every(x=>Number.isFinite(x)&&Math.abs(x)<.78))
assert.ok(score(take,{music:false,effects:false}).every(x=>x===0))
const rms=a=>Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length)
const peak=a=>a.reduce((p,v)=>Math.max(p,Math.abs(v)),0)
const stats=a=>({rms:rms(a).toFixed(4),peak:peak(a).toFixed(4)})
const music=score(take,{effects:false}),fx=score(take,{music:false})
console.log({ms,all:stats(raw),music:stats(music),effects:stats(fx)})
for(const c of take.cues){
  const start=sample(c.frame/take.fps),end=sample((c.frame+c.frames)/take.fps)
  console.log(c.director?.kind,stats(raw.subarray(start,end)),stats(fx.subarray(start,end)))
}
const combined=mix({...take,preview:'hero'})
console.log('with dialogue',stats(combined))
write('score',raw);write('dialogue',combined);write('music',music);write('effects',fx)
const action=(result,arrival,release=.48)=>score({frames:90,fps:30,cues:[{frame:0,frames:75,
  director:{kind:'cast',release,arrival,result}}]},{music:false})
const impact=action('hit',1.18),miss=action('miss',1.18),unknown=action('unknown',1.18)
const delta=(a,b,from,to)=>rms(a.slice(sample(from),sample(to)).map((v,i)=>v-b[sample(from)+i]))
assert.equal(delta(impact,unknown,0,1.18),0)
assert.ok(delta(impact,unknown,1.18,1.28)>.06)
assert.ok(delta(impact,unknown,1.18,1.28)>delta(miss,unknown,1.18,1.28))
assert.deepEqual(action('hit',2.5),action('unknown',2.5))
assert.ok(!action('block',1.18).every((s,i)=>s===impact[i]))
const step=(action,result)=>score({frames:60,fps:30,cast:original.cast,cues:[
  {frame:0,frames:60,action,actor:'a',target:'b',director:{kind:'drive',result}}]},{music:false})
const walk=step('approach','unknown'),idle=step('speak','unknown')
assert.deepEqual(walk,step('approach','hit'),'走位不能触发命中声')
for(const t of driveContacts)assert.ok(delta(walk,idle,t,t+.06)>.035,'缺失脚步 '+t)
console.log('replay, hit, miss, block, cutoff, footsteps and silence passed',out)
