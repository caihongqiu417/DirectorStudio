import {homedir as reviewHome} from 'node:os'
// 原量表由 avcheck 提供。将其输出重定向到本线，仅读取以前的模型决策。
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {runPlayerCases,playerSfx} from '../avcheck/players.ts'
import {editSelection} from '../avcheck/scoped-sfx.ts'
import {audibleEnd} from '../avcheck/decay.ts'
import {wave} from '../avcheck/fixture.ts'
import {designSfx,planSfx,renderSfx,kinds} from './index.ts'

const dir=resolve(process.argv[2]||reviewHome() + '/Documents/SkillStudioDev/contrib/soundfx','cross')
mkdirSync(resolve(dir,'current'),{recursive:true})
const read=f=>JSON.parse(readFileSync(f,'utf8'))
const baseline=read(new URL('../avcheck/cross-baseline.json',import.meta.url))
const history=read(resolve(dir,'../../avcheck/quality/model-sfx.json'))
const current=process.argv.includes('--use-current')?read(resolve(dir,'current/players.json')):
  await runPlayerCases(baseline.seed,resolve(dir,'current')+'/')
assert.deepEqual(current.sfx.map(x=>x.text),baseline.sfx.map(x=>x.text))
assert.equal(current.rate,baseline.rate)
const digest=b=>createHash('sha256').update(b).digest('hex')
const files=['recipe.ts','synth.ts','../avcheck/players.ts','../avcheck/quality.ts','../avcheck/scoped-sfx.ts','../avcheck/decay.ts']
const hashes=()=>Object.fromEntries(files.map(f=>[f,digest(readFileSync(new URL(f,import.meta.url)))]))
const before=hashes()
const report={hashes:before,baseline:baseline.sfx,current:current.sfx,rows:[],isolation:[]}
const save=()=>writeFileSync(resolve(dir,'results.json'),JSON.stringify(report,null,2))
const power=(pcm,a=0,b=pcm.length)=>{
  let sum=0
  for(let i=a;i<b;i++)sum+=pcm[i]**2
  return sum/Math.max(1,b-a)
}
const cache=new Map()
async function measure(item,seed,hz,material,mode,time=0){
  const {kind,want,text}=item
  const base=designSfx(material)
  const plan=planSfx(text,base,mode==='selection'?{kind}:undefined)
  const next=mode==='selected-text'?await editSelection(base,kind,undefined,1.2,'text',text):plan.recipe
  const draw=(r,k)=>renderSfx(r,{kind:k,seed,time,duration:1.2},hz)
  const original=k=>{
    const key=JSON.stringify([seed,hz,material,time,k])
    if(!cache.has(key))cache.set(key,draw(base,k))
    return cache.get(key)
  }
  const a=original(kind),b=draw(next,kind)
  const other=kinds.filter(k=>k!==kind&&digest(original(k))!==digest(draw(next,k)))
  const head=Math.round(hz*.12)
  const value=x=>want==='short'||want==='long'?power(x,Math.round(hz*.2))/Math.max(power(x,0,head),1e-16):power(x)
  const db=10*Math.log10(Math.max(value(b),1e-16)/Math.max(value(a),1e-16))
  const endDelta=audibleEnd(b,hz)-audibleEnd(a,hz)
  const keepAttack=digest(a.subarray(0,head))===digest(b.subarray(0,head))
  const ratioPass=(want==='short'||want==='quiet'?db< -1:db>1)&&!other.length
  const acoustic=want==='short'?endDelta<=-.02:want==='long'?endDelta>=.02:want==='keep'?digest(a)===digest(b):ratioPass
  const passed=acoustic&&!other.length&&(!item.preserveAttack||keepAttack)
  const row={seed,hz,kind,text,want,mode,material,db,endDelta,ratioPass,keepAttack,other,passed,unresolved:plan.unresolved,edits:plan.edits}
  report.rows.push(row)
  if(mode==='selection'&&want==='short'&&kind==='release'){
    const reel=new Float32Array(a.length+b.length)
    reel.set(a);reel.set(b,a.length)
    writeFileSync(resolve(dir,'release-ab.wav'),wave(reel,hz))
    writeFileSync(resolve(dir,'release.sfx.json'),JSON.stringify(next,null,2))
  }
  save()
}
for(const [i,item] of history.entries())if(item.additional)
  await measure(item,609,24000,i%2?'整体用木头':'整体用水晶','selection',.41)
for(const [seed,hz,material] of [[201,24000,'整体用水晶'],[1821,44100,'整体用木头']]){
  for(const item of playerSfx)for(const mode of ['direct-text','selected-text'])
    await measure(item,seed,hz,material,mode)
}
// avcheck 的 14～147 ms 窗口，逐样比较选区与另外九个声部，只复跑本轮的文字动作。
for(const seed of [201,1821])for(const kind of kinds){
  const rate=24000,base=designSfx('整体用水晶')
  const next=await editSelection(base,kind,[.014,.147],1.2,'text','响一点')
  const draw=(r,k)=>renderSfx(r,{kind:k,seed,time:0,duration:1.2},rate)
  const a=draw(base,kind),b=draw(next,kind)
  const pristine=a.every((v,i)=>i>=336&&i<3528||Object.is(v,b[i]))
  const audibleDiff=a.some((v,i)=>i>=336&&i<3528&&Math.abs(v-b[i])>1e-6)
  const otherKinds=kinds.every(k=>k===kind||digest(draw(base,k))===digest(draw(next,k)))
  report.isolation.push({seed,kind,pristine,audibleDiff,otherKinds,passed:pristine&&audibleDiff&&otherKinds})
}
assert.deepEqual(hashes(),before)
save()
for(const [label,rows] of Object.entries({baseline:baseline.sfx,current:current.sfx,
  direct:report.rows.filter(x=>x.mode==='direct-text'),scoped:report.rows.filter(x=>x.mode==='selected-text'),
  extra:report.rows.filter(x=>x.mode==='selection'),isolation:report.isolation})){
  const failures=rows.filter(x=>!(x.passed??x.status==='pass'))
  console.log(label,rows.length-failures.length,'/',rows.length,failures.map(x=>x.text??x.kind))
  if(label!=='baseline'&&failures.length)process.exitCode=2
}
