import {homedir as reviewHome} from 'node:os'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runPlayerCases } from './players.js'

const root=reviewHome() + '/Documents/SkillStudioDev/contrib/avcheck/quality/cross'
const stamp=new Date().toISOString().replace(/[:.]/g,'-')
const dir=join(root,stamp)
await mkdir(dir,{recursive:true})
const sha=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex')
const read=async(name:string)=>readFile(new URL(name,import.meta.url))
const bytes=await read('./cross-baseline.json')
type Report=Awaited<ReturnType<typeof runPlayerCases>>
const baseline:Report=JSON.parse(bytes.toString('utf8'))
const calibration=JSON.parse((await read('./cross-versions.json')).toString('utf8'))
async function versions(){
  const files:Record<string,string>={}
  for(const module of ['music','soundfx','mixlab']){
    const folder=new URL('../'+module+'/',import.meta.url)
    for(const item of (await readdir(folder)).sort()){
      if(item.endsWith('.ts'))files[fileURLToPath(new URL(item,folder))]=sha(await readFile(new URL(item,folder)))
    }
  }
  return files
}
const before=await versions()
const now=await runPlayerCases(baseline.seed,dir+'/')
assert.deepEqual(await versions(),before,'SDK 文件在复测中改变，请重跑')
function cases(r:Report){
  return [
    ...r.pairs.map(x=>({input:[x.axis,x.promptA,x.promptB],status:x.status})),
    ...r.followups.map(x=>({input:[x.first,x.prompt,x.volumeOnly],status:x.status})),
    ...r.sfx.map(x=>({input:[x.kind,x.text,x.want,x.protected,x.metric],status:x.status}))
  ]
}
const original=cases(baseline),actual=cases(now)
assert.equal(now.rate,baseline.rate)
assert.deepEqual(actual.map(r=>r.input),original.map(r=>r.input),'量表或原输入已改变')
const delta=actual.map((r,i)=>({case:i+1,input:r.input,previous:original[i].status,current:r.status}))
const changedFiles=Object.entries(calibration.files as Record<string,string>).filter(([path,old])=>before[fileURLToPath(new URL(path,import.meta.url))]!==old).map(([path])=>path)
const revision={before:calibration.observedAt,current:stamp,knownFilesChanged:changedFiles,currentFiles:before}
const result={dir,seed:now.seed,hz:now.rate,baselineSha256:sha(bytes),oracleSha256:sha(await read('./players.ts')),revision,delta,
  previousFail:delta.filter(x=>x.previous==='fail').map(x=>x.case),currentFail:delta.filter(x=>x.current==='fail').map(x=>x.case),
  changes:delta.filter(x=>x.previous!==x.current),details:join(dir,'players.json')}
await writeFile(join(dir,'comparison.json'),JSON.stringify(result,null,2))
await writeFile(join(root,'latest.json'),JSON.stringify(result,null,2))
console.log(JSON.stringify({dir,knownFilesChanged:changedFiles,changedCases:result.changes.length,currentFail:result.currentFail}))
if(process.argv.includes('--gate')&&result.currentFail.length)process.exitCode=2
