import {homedir as reviewHome} from 'node:os'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {cpus} from 'node:os'
import {spawnSync} from 'node:child_process'
import {kinds,designSfx,renderSfx} from './index.ts'

const out=resolve(process.argv[2]||reviewHome() + '/Documents/SkillStudioDev/contrib/soundfx')
const files=['A-flow','B-hold','AB','AB-matched','edit-AB','layers','hit','moved','hit-miss','events',...kinds]
const results={node:process.version,cpu:cpus()[0].model,rate:48000,files:{},ms:{}}
const rounded=x=>Number(x.toFixed(2))
for(const name of files){
  const file=resolve(out,name+'.wav')
  const b=readFileSync(file)
  if(b.toString('ascii',0,4)!=='RIFF'||b.readUInt16LE(22)!==1||b.readUInt32LE(24)!==48000||
    b.readUInt16LE(34)!==16||b.readUInt32LE(40)!==b.length-44)throw Error('WAV 格式异常')
  let peak=0,peakAt=0,energy=0
  for(let j=44;j<b.length;j+=2){
    const v=b.readInt16LE(j)/32768
    if(Math.abs(v)>peak){peak=Math.abs(v);peakAt=(j-44)/2}
    energy+=v*v
  }
  const n=(b.length-44)/2
  const rmsDb=rounded(10*Math.log10(energy/n))
  const result=spawnSync('ffmpeg',['-hide_banner','-nostats','-i',file,'-af','ebur128=peak=true',
    '-f','null','-'],{stdio:['ignore','ignore','pipe'],encoding:'utf8'})
  if(result.status!==0)throw result.error??Error(result.stderr)
  const summary=result.stderr.split('Summary:').at(-1)
  const truePeak=Number(summary.match(/Peak:\s+([-\d.]+)/)?.[1])
  const loudness=n>=19200?Number(summary.match(/I:\s+([-\d.]+)/)?.[1]):null
  if(!(truePeak<=-3&&rmsDb>-47))throw Error(name+' 峰值或平均电平超出示例验收范围')
  results.files[name]={rmsDb,truePeak,loudness,peakMs:rounded(peakAt/48),sha256:createHash('sha256').update(b).digest('hex')}
}
const recipe=designSfx('')
for(const kind of kinds){
  const times=[]
  for(let i=0;i<23;i++){
    const t=performance.now()
    renderSfx(recipe,{kind,seed:i,time:0,duration:0},48000)
    if(i>=3)times.push(performance.now()-t)
  }
  times.sort((a,b)=>a-b)
  results.ms[kind]={p50:rounded((times[9]+times[10])/2),p95:rounded(times[18])}
}
console.table(Object.fromEntries(Object.entries(results.files).map(([k,{sha256,...m}])=>[k,{...m,...results.ms[k]}])))
writeFileSync(resolve(out,'review.json'),JSON.stringify(results,null,2))
