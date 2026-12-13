// 同曲、同谱、同一播放位置。只改变互动事件和监听总线，五个短片统一加首尾淡化。
import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {examples} from './examples.ts'
import {auditionMix,auditionStems,cuesFor} from './interactive.ts'
import {wave} from './wav.ts'

const root=join(homedir(),'Documents/SkillStudioDev/contrib/music/interactive')
mkdirSync(root,{recursive:true})
const rate=48000,seconds=7,n=rate*seconds,fade=rate*.02
const channels=['left','right'],mix={musicDb:-3,sfxDb:0}
const {recipe}=examples().find(item=>item.file==='water')
assert.equal(recipe.title,'水上折光')
const contact=cuesFor('contact',seconds),miss=cuesFor('miss',seconds)
assert.deepEqual(contact.slice(0,3),miss.slice(0,3))
assert.equal(contact[3].time,miss[3].time)
const original=auditionMix(recipe,[],seconds,rate,{...mix,mode:'dry'})
const hit=auditionStems(recipe,contact,seconds,rate,mix)
const missed=auditionStems(recipe,miss,seconds,rate,mix)
function edge(src){
  const out={left:src.left.slice(),right:src.right.slice()}
  for(const ch of channels){
    assert.equal(out[ch].length,n)
    for(let j=0;j<fade;j++){
      const g=.5-.5*Math.cos(Math.PI*j/fade)
      out[ch][j]*=g;out[ch][n-1-j]*=g
    }
  }
  return out
}
const clips={
  dry:edge(original),contact:edge(hit),miss:edge(missed),
  'contact-bgm':edge(hit.music),'contact-fx':edge(hit.sfx)
}
const order=['dry','contact','miss']
const combined={left:new Float32Array(n*3),right:new Float32Array(n*3)}
for(const [k,name] of order.entries()){
  for(const ch of channels)combined[ch].set(clips[name][ch],k*n)
}
function stats(a,from=0,to=a.left.length/rate){
  let sum=0,peak=0,count=0
  for(const ch of channels)for(let i=Math.round(from*rate);i<Math.round(to*rate);i++){
    const x=a[ch][i]
    sum+=x*x;count++;peak=Math.max(peak,Math.abs(x))
  }
  return {peak,rmsDb:10*Math.log10(sum/count)}
}
const files={}
for(const [name,a] of Object.entries({...clips,trio:combined})){
  const item=stats(a)
  assert.ok(item.peak>0&&item.peak<.89)
  const file='water-'+name+'.wav'
  files[file]={seconds:a.left.length/rate,...item}
  writeFileSync(join(root,file),wave(a,rate))
}
const pcm=name=>readFileSync(join(root,'water-'+name+'.wav')).subarray(44)
const trio=pcm('trio')
assert.deepEqual(trio,Buffer.concat(order.map(pcm)))
assert.equal(trio.length,3*n*4)
for(const at of [n,2*n])assert.equal(trio.readBigUInt64LE((at-1)*4),0n)
let sumError=0,maxLSB=0
const full=pcm('contact'),bgm=pcm('contact-bgm'),fx=pcm('contact-fx')
// 让位包络可在前一毫秒内起效。核对最终文件中蓄势前这一秒的整段 PCM16。
assert.deepEqual(full.subarray(0,rate*4),pcm('dry').subarray(0,rate*4))
assert.deepEqual(full.subarray(0,rate*4),pcm('miss').subarray(0,rate*4))
for(let i=0;i<full.length;i+=2){
  maxLSB=Math.max(maxLSB,Math.abs(full.readInt16LE(i)-bgm.readInt16LE(i)-fx.readInt16LE(i)))
}
for(const ch of channels){
  for(let i=0;i<n;i++)sumError=Math.max(sumError,Math.abs(clips.contact[ch][i]-clips['contact-bgm'][ch][i]-clips['contact-fx'][ch][i]))
}
assert.ok(maxLSB<=1&&sumError<1e-6)
const impact=contact[3].time
const windows=Object.fromEntries(Object.entries(clips).map(([name,a])=>[name,stats(a,impact,impact+.18)]))
const report={title:recipe.title,seed:recipe.seed,rate,mix,fadeMs:fade/rate*1000,order,contact,miss,files,
  sumError,maxLSB,samePCM16FirstSecond:true,byteIdenticalConcatenation:true,seamsAtZero:true,atResult180ms:windows}
for(const [name,events] of Object.entries({contact,miss})){
  writeFileSync(join(root,'water-'+name+'.music.json'),JSON.stringify({recipe,events},null,2))
}
writeFileSync(join(root,'water-preview.json'),JSON.stringify(report,null,2))
console.log(root)
console.table(files)
console.log({sumError,maxLSB,windows})
