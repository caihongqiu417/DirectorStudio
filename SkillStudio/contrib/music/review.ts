import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {homedir,cpus} from 'node:os'
import {musicDuration,renderMusic,parts,wave,type Stereo} from './index.js'
import {examples} from './examples.js'

const root=join(homedir(),'Documents/SkillStudioDev/contrib/music')
const sr=48000
mkdirSync(root,{recursive:true})
const channels=['left','right'] as const
function stats(pcm:Stereo,t=0,secs=pcm.left.length/sr){
  let sum=0,peak=0,at=0,count=0
  for(const ch of channels)for(let i=Math.round(t*sr);i<Math.min(pcm[ch].length,Math.round((t+secs)*sr));i++){
    const x=pcm[ch][i]
    if(!Number.isFinite(x))throw Error('非有限采样')
    if(Math.abs(x)>peak){peak=Math.abs(x);at=i}
    sum+=x*x;count++
  }
  const rms=Math.sqrt(sum/count)
  return {peak,at:at/sr,rms,db:20*Math.log10(rms)}
}
function clip(pcm:Stereo,t:number,d:number){
  const trim=(x:Float32Array)=>x.slice(Math.round(t*sr),Math.round((t+d)*sr))
  return {left:trim(pcm.left),right:trim(pcm.right)}
}
function chain(clips:Stereo[],fade=false){
  const n=clips.reduce((n,x)=>n+x.left.length,0)
  const mix={left:new Float32Array(n),right:new Float32Array(n)}
  let at=0
  for(const pcm of clips){
    for(const ch of channels){
      const a=pcm[ch]
      for(let i=0;i<a.length;i++)
        mix[ch][i+at]=a[i]*(fade?Math.min(1,i/960,(a.length-i-1)/960):1)
    }
    at+=pcm.left.length
  }
  return mix
}
function save(file:string,a:Stereo){writeFileSync(join(root,file+'.wav'),wave(a,sr))}
const results=examples().map(({recipe:r,events:e,file})=>{
  const d=musicDuration(r),start=performance.now()
  const pcm=renderMusic(r,e,d,sr)
  const ms=performance.now()-start
  const flat=renderMusic(r,[],d,sr)
  const two=renderMusic(r,[...e,...e.map(event=>({...event,time:event.time+d}))],d*2,sr)
  const seam=channels.map(ch=>{
    const n=pcm[ch].length
    let error=0,step=0,splice=0
    for(let i=0;i<n;i++){
      error+=(two[ch][i]-two[ch][i+n])**2
      splice=Math.max(splice,Math.abs(two[ch][i]-pcm[ch][i]))
      if(i)step+=(pcm[ch][i]-pcm[ch][i-1])**2
    }
    return {ch,delta:Math.abs(pcm[ch][0]-pcm[ch][n-1]),stepRMS:Math.sqrt(step/(n-1)),repeatRMS:Math.sqrt(error/n),prefixMax:splice}
  })
  const windows=e.map(event=>{
    const {kind,time,duration}=event
    const t=kind==='charge'?time+.45*duration:time
    const len=kind==='charge'?.5*duration:kind==='miss'?.48:.11
    return {kind,t,len,diffDB:stats(pcm,t,len).db-stats(flat,t,len).db}
  })
  const solos:Stereo[]=[]
  const sum={left:new Float32Array(pcm.left.length),right:new Float32Array(pcm.left.length)}
  const stems=parts.map(p=>{
    const solo=structuredClone(r)
    for(const q of parts)if(q!==p)solo.layers[q].gain=0
    const a=renderMusic(solo,e,d,sr)
    for(const ch of channels)for(let i=0;i<a[ch].length;i++)sum[ch][i]+=a[ch][i]
    solos.push(clip(a,p==='answer'?4.6*d/24:d/3,3))
    save(file+'-'+p,a)
    return {p,...stats(a)}
  })
  for(const ch of channels)for(let i=0;i<pcm[ch].length;i++)sum[ch][i]-=pcm[ch][i]
  const contact=e.find(x=>x.kind==='contact')!,from=contact.time-.9
  const compare=[[],[contact],[{...contact,kind:'miss'}]].map(events=>{
    const a=renderMusic(r,events,from+3,sr)
    return clip(a,from,3)
  })
  save(file+'-seam',chain([clip(pcm,d-3,3),clip(pcm,0,3)]))
  save(file+'-solos',chain(solos,true))
  save(file+'-compare',chain(compare,true))
  const result={file,ms,samples:pcm.left.length,full:stats(pcm),seam,windows,stems,sumError:stats(sum).peak,
    response:compare.map(a=>stats(a,1.2,1.2).db)}
  console.log(JSON.stringify(result))
  return result
})
writeFileSync(join(root,'metrics.json'),JSON.stringify({device:cpus()[0].model,node:process.version,sr,results},null,2))
