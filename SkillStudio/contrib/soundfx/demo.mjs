import {homedir as reviewHome} from 'node:os'
import {writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {designSfx,renderSfx,kinds} from './index.ts'
import {takes} from './project.mjs'
import example from './example.json' with {type:'json'}

const out=resolve(process.argv[2]||reviewHome() + '/Documents/SkillStudioDev/contrib/soundfx')
mkdirSync(out,{recursive:true})
const rate=48000
function wav(name,pcm){
  const bytes=pcm.length*2, b=Buffer.alloc(44+bytes)
  b.write('RIFF'); b.writeUInt32LE(bytes+36,4); b.write('WAVEfmt ',8); b.writeUInt32LE(16,16)
  b.writeUInt16LE(1,20); b.writeUInt16LE(1,22); b.writeUInt32LE(rate,24)
  b.writeUInt32LE(rate*2,28); b.writeUInt16LE(2,32); b.writeUInt16LE(16,34)
  b.write('data',36); b.writeUInt32LE(bytes,40)
  for(let i=0;i<pcm.length;i++){
    if(!Number.isFinite(pcm[i])||Math.abs(pcm[i])>1)throw Error(name+' 超过数字满幅或样本无效')
    b.writeInt16LE(Math.round(pcm[i]*32767),44+i*2)
  }
  writeFileSync(resolve(out,name+'.wav'),b)
}
const {cues}=example
function mix(recipe,events=cues,volume=.88){
  const y=new Float32Array(Math.round(2.6*rate))
  for(const event of events){
    const x=renderSfx(recipe,event,rate),offset=Math.round(event.time*rate)
    if(offset+x.length>y.length)throw RangeError('示例时间轴长度不足')
    for(let j=0;j<x.length;j++)y[offset+j]+=x[j]*volume
  }
  return y
}
const flow=designSfx(example.flow)
const hold=designSfx(example.hold)
const a=mix(flow),b=mix(hold)
wav('A-flow',a);wav('B-hold',b)
const ab=new Float32Array(a.length+b.length)
ab.set(a);ab.set(b,a.length);wav('AB',ab)
// 此对照片段按首次测得的两条完整录音响度差调整试听电平，配方和运行音量均保留。
ab.set(b.map(x=>x*10**(-3.9/20)),a.length)
wav('AB-matched',ab)
const revised=designSfx(example.edit,flow)
ab.set(mix(revised),a.length);wav('edit-AB',ab)
const projects=await takes(out)
for(const [i,take] of projects.entries()){
  const pcm=mix(flow,take.cues,take.volume)
  wav(take.name,pcm);ab.set(pcm,i*a.length)
}
wav('hit-miss',ab)
const layers=[
  {kind:'field',time:0,duration:2.12,seed:663},
  {kind:'dash',time:.47,duration:.32,seed:190},
  {kind:'shield',time:1.21,duration:.78,seed:810},
  {kind:'shatter',time:1.37,duration:.87,seed:50}
]
const secondary=mix(hold,layers,.33)
wav('layers',a.map((x,i)=>x+secondary[i]))
const reel=new Float32Array(14*rate)
for(const [index,kind] of kinds.entries()){
  const x=renderSfx(designSfx(''),{kind,time:0,duration:0,seed:41+index},rate)
  wav(kind,x)
  reel.set(x,Math.round(index*1.4*rate))
}
wav('events',reel)
writeFileSync(resolve(out,'example.json'),JSON.stringify({rate,cues,flow,hold,revised,layers,projects},null,2))
for(const [name,r] of Object.entries({flow,hold,revised}))
  writeFileSync(resolve(out,name+'.sfx.json'),JSON.stringify(r,null,2))
