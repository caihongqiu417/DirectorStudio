import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {inputs,fixtures} from '../castinput/load.mjs'
import {bytesOf,sha} from '../pack.mjs'
import {propose} from './index.mjs'
const [home,plans]=process.argv.slice(2)
const dest=await mkdtemp(join(home,'casttrial','build-'))
const rows=[]
console.log(dest)
for await(const source of inputs(home)){
  const {i,counts,info,receipt}=source
  const target=counts.frames.length?null:await readFile(join(plans,i+'.target.json'))
  const result=await propose(source,target)
  const {mode,ticks,token,signature}=result
  console.log(i,mode,ticks,counts.frames.length,counts.intervals.length)
  await writeFile(join(dest,i+'.directorpack'),result.bytes,{flag:'wx'})
  rows.push({timing:info.timing,host:fixtures.host,receipt:fixtures.stamp,source:receipt.copy,copy:signature,
    mode,ticks,token,fit:target?await sha(target):null})
}
await writeFile(join(dest,'selection.json'),bytesOf(rows),{flag:'wx'})
