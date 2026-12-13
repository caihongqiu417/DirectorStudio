// 从 SkillStudio 运行 node --import tsx contrib/music/earcheck.mjs [--frozen]。
// 验收器原输入不变。音频层用起伏和频段能量，不以散列、音差或相位当听感。
// --frozen 使用 earcheck/baseline 中保存的 cross/after 原始 WAV、配方和输入。
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {musicDuration, planMusic, renderMusic, wave, parts} from './index.ts'

const root=join(homedir(),'Documents/SkillStudioDev/contrib/music')
const dest=join(root,'earcheck')
const old=process.argv.includes('--frozen')?join(dest,'baseline'):join(root,'cross/after')
const audit=JSON.parse(readFileSync(join(old,'players.json'),'utf8'))
const rate=16000,seed=10207
const cuts={first3:3,first8:8,full:Infinity}
assert.equal(audit.rate,rate);assert.equal(audit.seed,18473);assert.equal(audit.pairs.length,18)
mkdirSync(dest,{recursive:true})

function readPcm(buf){
  // 只接受本线的 PCM16 立体声 WAV，未对旧版另行压缩、混音或改采样率。
  assert.equal(buf.toString('ascii',0,4),'RIFF')
  assert.equal(buf.toString('ascii',8,12),'WAVE')
  let pcm,ok=false
  for(let pos=12;pos+8<=buf.length;){
    const name=buf.toString('ascii',pos,pos+4),length=buf.readUInt32LE(pos+4)
    pos+=8
    if(name==='fmt '){
      assert.equal(buf.readUInt16LE(pos),1);assert.equal(buf.readUInt16LE(pos+2),2)
      assert.equal(buf.readUInt32LE(pos+4),rate);assert.equal(buf.readUInt16LE(pos+14),16)
      ok=true
    }else if(name==='data'){
      assert.equal(length%4,0);assert.ok(pos+length<=buf.length)
      pcm=new Int16Array(buf.buffer,buf.byteOffset+pos,length/2)
    }
    pos+=length+(length%2)
  }
  assert.ok(ok&&pcm?.length>0)
  return pcm
}

// 128 ms Hann 窗、50 ms 步长。各窗独立做 FFT，先加两声道功率，避免左右反相抵消。
// 三分之一倍频程近似分组。每窗的能量开方，同一时段的各频带拼接成向量后归一化。
// 相位变化对波形余弦影响很大，对这个能量指标的影响较小。纯增益变化两者都不计。
const N=2048,hop=800
const re=new Float64Array(N),im=new Float64Array(N)
const cosine=new Float64Array(N),sine=new Float64Array(N),win=new Float64Array(N)
const rev=new Uint16Array(N)
const edges=[0,32,40,50,63,80,100,125,160,200,250,315,400,500,630,800,1000,1250,1600,2000,2500,3150,4000,5000,6300,8001]
const nBands=edges.length-1,band=new Uint8Array(N/2+1)
for(let i=0;i<N;i++){
  cosine[i]=Math.cos(2*Math.PI*i/N);sine[i]=-Math.sin(2*Math.PI*i/N)
  win[i]=.5-.5*cosine[i]
  rev[i]=rev[i>>1]>>1|(i&1?N/2:0)
  if(i<=N/2)band[i]=edges.findIndex(x=>x>i*rate/N)-1
}
function addFrame(samples,limit,start,ch,dst,offset){
  im.fill(0)
  for(let n=0;n<N;n++){
    const i=(start+n)*2+ch
    re[rev[n]]=i>=0&&i<limit?samples[i]*win[n]:0
  }
  for(let half=1;half<N;half*=2){
    const step=N/(half*2)
    for(let base=0;base<N;base+=2*half){
      for(let j=0;j<half;j++){
        const i=base+j,k=i+half,a=cosine[j*step],b=sine[j*step]
        const x=a*re[k]-b*im[k],y=b*re[k]+a*im[k]
        re[k]=re[i]-x;im[k]=im[i]-y
        re[i]+=x;im[i]+=y
      }
    }
  }
  for(let j=1;j<=N/2;j++)dst[offset+band[j]]+=re[j]*re[j]+im[j]*im[j]
}
function bands(samples){
  const frames=Math.ceil(samples.length/(2*hop))
  const result=new Float64Array(frames*nBands)
  for(let i=0;i<frames;i++){
    const start=i*hop+hop/2-N/2
    for(let ch=0;ch<2;ch++)addFrame(samples,samples.length,start,ch,result,i*nBands)
  }
  return result.map(Math.sqrt)
}
function fit(a,b){
  let aa=0,bb=0,ab=0
  for(let i=0;i<a.length;i++){
    aa+=a[i]*a[i]
    if(i<b.length)ab+=a[i]*b[i]
  }
  for(let i=0;i<b.length;i++)bb+=b[i]*b[i]
  if(!aa||!bb)return null
  return ab/Math.sqrt(aa*bb)
}
// 分频段观察是否只有上方的小装饰发生变化。功率占比和相似度是定位线索，不能单独证明听觉掩蔽。
function groups(a,b){
  const ranges=[['low',0,160],['body',160,1000],['upper',1000,8001]]
  const energy=a=>a.reduce((sum,v)=>sum+v*v,0)
  const totalA=energy(a),totalB=energy(b)
  return Object.fromEntries(ranges.map(([part,lo,hi])=>{
    const pick=(_,i)=>edges[i%nBands]>=lo&&edges[i%nBands]<hi
    const x=a.filter(pick),y=b.filter(pick)
    return [part,{aPower:totalA?energy(x)/totalA:null,bPower:totalB?energy(y)/totalB:null,cosine:fit(x,y)}]
  }))
}
// 每 50 ms 检查双声道均方根。首个超过 −50 dBFS 的窗用于定位，和人耳辨别率无关。
function firstLevels(samples){
  const n=Math.min(3*rate*2,samples.length)
  let sum=0,peak=0,first=null
  for(let i=0;i<n;i+=2*hop){
    let segment=0
    const end=Math.min(n,i+2*hop)
    for(let j=i;j<end;j++){
      const v=samples[j]/32767
      segment+=v*v;peak=Math.max(peak,Math.abs(v))
    }
    if(first===null&&segment/(end-i)>1e-5)first=i/(2*rate)
    sum+=segment
  }
  return {peak,rmsDb:sum?10*Math.log10(sum/n):null,first}
}
function score(r,end,p){
  const seq=[]
  let beat=0
  for(const s of r.sections){
    for(const [start,midi,,velocity] of s.notes[p]){
      const sec=(beat+start)*60/r.bpm
      if(sec<end&&r.layers[p].gain*s.gain*s.mix[p]*velocity>0)
        seq.push([Math.round(1000*sec),midi])
    }
    beat+=s.bars*r.beatsPerBar
  }
  return seq.sort((a,b)=>a[0]-b[0]||a[1]-b[1])
}
function motion(seq){
  // 移调或整句整体平移不改变相邻音程与起音间距。
  return seq.slice(1).map(([t,m],i)=>[t-seq[i][0],m-seq[i][1]])
}
function commonSteps(a,b){
  const x=motion(a),y=motion(b)
  if(!x.length&&!y.length)return null
  // 允许相邻起音间距相差 50 ms，保留音程和出现顺序。此量不代表相同的乐器或和声。
  const dp=new Uint16Array(y.length+1)
  for(const [t,m] of x){
    let prev=0
    for(let j=1;j<=y.length;j++){
      const [u,n]=y[j-1],above=dp[j]
      dp[j]=Math.max(dp[j-1],above,prev+Number(m===n&&Math.abs(t-u)<=50))
      prev=above
    }
  }
  return 2*dp[y.length]/(x.length+y.length)
}
const mean=values=>{
  const xs=values.filter(x=>x!==null)
  return xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null
}
function checkMetrics(){
  const tone=hz=>Float64Array.from({length:2*rate},(_,i)=>Math.sin(2*Math.PI*hz*Math.floor(i/2)/rate))
  const x=tone(220),quieter=x.map(t=>.25*t),inverted=x.map(t=>-t)
  assert.ok(Math.abs(fit(bands(x),bands(quieter))-1)<1e-10)
  assert.ok(Math.abs(fit(bands(x),bands(inverted))-1)<1e-10)
  assert.ok(Math.abs(fit(x,inverted)+1)<1e-10)
  assert.ok(fit(bands(x),bands(tone(880)))<.01)
  assert.equal(commonSteps([[0,64],[250,67],[500,69]],[[200,52],[450,55],[700,57]]),1)
  assert.equal(commonSteps([],[]),null)
}
checkMetrics()
if(process.argv.includes('--self-test')){
  console.log('Energy, phase, frequency, transposition and silence controls passed.')
  process.exit(0)
}
const records={baseline:[],current:[]}
function source(id,prompt,version){
  if(version==='baseline'){
    const {recipe:r,events}=JSON.parse(readFileSync(join(old,id+'.music.json'),'utf8'))
    assert.deepEqual(events,[]);assert.equal(r.seed,seed)
    const samples=readPcm(readFileSync(join(old,id+'.wav')))
    assert.equal(samples.length,Math.round(rate*musicDuration(r))*2)
    return {r,samples,unresolved:[]}
  }
  const {recipe,unresolved}=planMusic(prompt)
  const r={...recipe,seed}
  // 与留存的 16 位音轨同精度。测量前不加任何声效或增益包络。
  const samples=readPcm(Buffer.from(wave(renderMusic(r,[],musicDuration(r),rate),rate)))
  return {r,samples,unresolved}
}
const rows=[]
const renderOnlyOld=process.argv.includes('--baseline-only')
const versions=renderOnlyOld?['baseline']:['baseline','current']
for(const [i,pair] of audit.pairs.entries()){
  const id=String(i+1).padStart(2,'0')
  const row={id,axis:pair.axis,promptA:pair.promptA,promptB:pair.promptB}
  for(const version of versions){
    const sides=['a','b'].map((side,j)=>{
      const key=id+side
      const {r,samples,unresolved}=source(key,j?pair.promptB:pair.promptA,version)
      const seconds=samples.length/(2*rate)
      const record={id:key,seconds,bpm:r.bpm,meter:r.beatsPerBar,unresolved,fullLevel:firstLevels(samples)}
      if(version==='current'){
        const solo=structuredClone(r)
        for(const part of parts)if(part!=='lead')solo.layers[part].gain=0
        record.leadLevel=firstLevels(readPcm(Buffer.from(wave(renderMusic(solo,[],Math.min(3,seconds),rate),rate))))
      }
      const inputs={}
      for(const [cut,t] of Object.entries(cuts)){
        const clip=samples.subarray(0,Math.min(samples.length,t*2*rate))
        record[cut]=Object.fromEntries(parts.map(p=>[p,score(r,Math.min(t,seconds),p)]))
        inputs[cut]={clip,bands:bands(clip),notes:record[cut]}
      }
      records[version].push(record)
      return inputs
    })
    const result={}
    for(const cut of Object.keys(cuts)){
      const [a,b]=sides.map(x=>x[cut])
      const sameNotes=parts.filter(p=>JSON.stringify(a.notes[p])===JSON.stringify(b.notes[p]))
      result[cut]={sameNotes,matchingSilent:sameNotes.filter(p=>!a.notes[p].length),
        leadSteps:commonSteps(a.notes.lead,b.notes.lead),bassSteps:commonSteps(a.notes.bass,b.notes.bass),
        waveCosine:fit(a.clip,b.clip),bandCosine:fit(a.bands,b.bands),frequencyRegions:groups(a.bands,b.bands)}
    }
    row[version]=result
  }
  rows.push(row)
}
const summary={}
for(const version of versions){
  const summaryFor={}
  for(const cut of Object.keys(cuts)){
    const overall={}
    for(const part of parts){
      const seen=new Map()
      for(const entry of records[version]){
        const list=entry[cut][part],key=JSON.stringify(list)
        if(!seen.has(key))seen.set(key,[])
        seen.get(key).push(entry.id)
      }
      const silent=seen.get('[]')?.length??0
      seen.delete('[]')
      const top=[...seen].sort((a,b)=>b[1].length-a[1].length)[0]
      overall[part]={distinctNonempty:seen.size,silent,mostCommonCount:top?.[1].length??0,
        mostCommonFirstSix:top?JSON.parse(top[0]).slice(0,6):[]}
    }
    const axes={}
    for(const axis of new Set(rows.map(r=>r.axis))){
      const group=rows.filter(x=>x.axis===axis).map(x=>({id:x.id,...x[version][cut]}))
      const sameCount=p=>group.filter(x=>x.sameNotes.includes(p)&&!x.matchingSilent.includes(p)).length
      const closest=group.filter(x=>x.bandCosine!==null).sort((a,b)=>b.bandCosine-a.bandCosine)[0]
      axes[axis]={n:group.length,identicalAllParts:group.filter(x=>x.sameNotes.length===parts.length).length,
        identicalLeads:sameCount('lead'),identicalBasses:sameCount('bass'),
        meanLeadSteps:mean(group.map(x=>x.leadSteps)),meanBassSteps:mean(group.map(x=>x.bassSteps)),
        meanWave:mean(group.map(x=>x.waveCosine)),meanBands:mean(group.map(x=>x.bandCosine)),
        closestBandPair:closest?.id??null,closestBands:closest?.bandCosine??null}
    }
    summaryFor[cut]={overall,axes}
  }
  summary[version]=summaryFor
}
const levels=Object.fromEntries(versions.map(v=>[v,records[v].map(({id,fullLevel,leadLevel})=>({id,fullLevel,leadLevel}))]))
const result={source:old,rate,seed,briefSeed:audit.seed,events:[],levels,method:[
  '按 A/B 原输入及原谱同一时间轴比较首 3 秒、首 8 秒及完整录音。长短不等时两段的相同部分计算内积，各自全长求范数，等同于较短一端补零。',
  '谱面只对比毫秒起点及 MIDI 音高，略过静音轨。合成时装饰音的抽稀与人性化微调未折入谱面。无音轨另计。相邻音程按有序最长公共子序列的匹配率计算，间距容差 50 ms，移调不影响结果。两侧都不足两个音则无该项。',
  'waveCosine 是等整体能量的双声道波形余弦，对相位敏感。bandCosine 用 128 ms Hann 窗、50 ms 步长做 FFT，按时间与近似三分之一倍频程分组，双声道功率相加，开方后比较整个时频向量的余弦。纯音量变化不改变两种结果。越近 1，越接近。',
  'frequencyRegions 记录低于 160 Hz、160 至 1000 Hz、1000 Hz 及以上三个频段各自的能量权重及归一余弦，不以此判定感知掩蔽。',
  'levels 以 PCM16 检查首 3 秒的峰值、双声道 RMS 分贝和首个 RMS 超过 −50 dBFS 的 50 ms 窗起点。主旋律独听只测当前合成器，基线只使用原有整曲 WAV。',
  '这些度量定位需要复听的相似段落，不是玩家的识别率或主观质量分数。'
],bandHz:edges,summary,rows}
const path=join(dest,renderOnlyOld?'baseline-only.json':'comparison.json')
writeFileSync(path,JSON.stringify(result,(_,value)=>typeof value==='number'?Number(value.toFixed(6)):value,2))
writeFileSync(join(dest,renderOnlyOld?'old-notes.json':'notes.json'),JSON.stringify(records))
const short=x=>typeof x==='number'?+x.toFixed(3):null
console.table(versions.flatMap(v=>Object.entries(summary[v]).flatMap(([span,data])=>Object.entries(data.axes).map(([axis,x])=>({
  version:v,span,axis,identicalLead:x.identicalLeads,identicalBass:x.identicalBasses,
  sameAll:x.identicalAllParts,wave:short(x.meanWave),bands:short(x.meanBands),closest:x.closestBandPair,similarity:short(x.closestBands)
})))))
console.log(path)
