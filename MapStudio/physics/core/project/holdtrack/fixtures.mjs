import {mkdtemp,mkdir,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {prepareHold} from './index.mjs'
import {sample} from './sample.mjs'
import {sha} from '../pack.mjs'

const base=resolve(process.argv[2])
const area=join(base,'holdtrack')
await mkdir(area,{recursive:true})
const out=await mkdtemp(join(area,'fixtures-'))
console.log(out)
const report=[]
for(let i=0;i<2;i++){
  const {bytes,receipt,data}=await sample(base,i)
  const s=await prepareHold(bytes,receipt,data)
  const info=s.preview()
  // Explicit approval for an isolated rehearsal only.
  const copy=await s.commit(bytes,{token:info.token,confirm:true})
  const original=await s.undo(copy.bytes)
  const restored=await s.redo(original)
  if(await sha(original)!==receipt.copy||await sha(restored)!==copy.signature)throw Error('回退副本不一致')
  await writeFile(join(out,i+'.directorpack'),restored,{flag:'wx'})
  report.push({...info,signature:copy.signature})
}
await writeFile(join(out,'report.json'),JSON.stringify(report),{flag:'wx'})
