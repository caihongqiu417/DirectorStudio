// 直接调用邻线原判定，额外的响度、声部与波形指标仅供解释。所有输出定向到自己的目录。
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {runPlayerCases} from '../avcheck/players.ts'
import {planMusic,renderMusic,musicDuration,parts,wave} from './index.ts'

const root=join(homedir(),'Documents/SkillStudioDev/contrib/music/cross',process.argv.includes('--current')?'current':'')
const dir=join(root,'after')
mkdirSync(dir,{recursive:true})
const first=JSON.parse(readFileSync(new URL('./baseline.json',import.meta.url)))
const before=first.pairs
const baseline=JSON.parse(readFileSync(new URL('../avcheck/cross-baseline.json',import.meta.url)))
assert.deepEqual(before,baseline.pairs.map(({axis,promptA,promptB,pcm,status})=>({axis,promptA,promptB,pcm,status})))
assert.deepEqual(first.followups,baseline.followups)
const current=await runPlayerCases(first.seed,dir+'/')
assert.equal(current.rate,16000)
assert.deepEqual(current.pairs.map(p=>[p.axis,p.promptA,p.promptB]),before.map(p=>[p.axis,p.promptA,p.promptB]))
const followups=r=>r.followups.map(({first,prompt,volumeOnly})=>[first,prompt,volumeOnly])
assert.deepEqual(followups(current),followups(first))
assert.equal(current.pairs.length,18)
function side(prompt,key,expected){
  const recipe={...planMusic(prompt).recipe,seed:10207}
  const seconds=musicDuration(recipe)
  const pcm=renderMusic(recipe,[],seconds,current.rate)
  const h=createHash('sha256')
  for(const a of [pcm.left,pcm.right])h.update(new Uint8Array(a.buffer,a.byteOffset,a.byteLength))
  assert.equal(h.digest('hex'),expected)
  const notes=p=>recipe.sections.flatMap(s=>s.notes[p])
  const counts=Object.fromEntries(parts.map(p=>[p,notes(p).length]))
  const file=join(dir,key)
  writeFileSync(file+'.music.json',JSON.stringify({recipe,events:[]}))
  writeFileSync(file+'.wav',wave(pcm,current.rate))
  return {pcm,counts,recipe}
}
function distance(a,b){
  let xx=0,yy=0,xy=0
  for(const ch of ['left','right']){
    assert.equal(a[ch].length,b[ch].length)
    for(let i=0;i<a[ch].length;i++){
      const x=a[ch][i],y=b[ch][i]
      xx+=x*x;yy+=y*y;xy+=x*y
    }
  }
  // 两轨分别除以各自的 RMS，纯增益变化将得到零。
  return {rmsDb:10*Math.log10(yy/xx),normalizedDifference:Math.sqrt(Math.max(0,2-2*xy/Math.sqrt(xx*yy)))}
}
const pairs=current.pairs.map((pair,i)=>{
  const id=String(i+1).padStart(2,'0')
  const a=side(pair.promptA,id+'a',pair.pcm[0]),b=side(pair.promptB,id+'b',pair.pcm[1])
  const changedNotes=parts.filter(p=>a.recipe.sections.some((s,k)=>JSON.stringify(s.notes[p])!==JSON.stringify(b.recipe.sections[k].notes[p])))
  const result={id,axis:pair.axis,promptA:pair.promptA,promptB:pair.promptB,before:before[i].status,after:pair.status,seconds:pair.seconds,notes:[a.counts,b.counts],changedNotes,...distance(a.pcm,b.pcm)}
  console.log(id,pair.axis,result.before,'->',pair.status,changedNotes.join('/'),result.normalizedDifference.toFixed(3))
  return result
})
const digest=file=>createHash('sha256').update(readFileSync(new URL(file,import.meta.url))).digest('hex')
const report={seed:current.seed,rate:current.rate,scoreSeed:10207,
  source:Object.fromEntries(['../avcheck/players.ts','./design.ts','./arrange.ts','./intro.ts','./inflection.ts','./render.ts','./scores.ts','./instruments.ts'].map(f=>[f,digest(f)])),
  pairs,followups:current.followups}
console.log(report.followups)
writeFileSync(join(root,'comparison.json'),JSON.stringify(report,null,2))
