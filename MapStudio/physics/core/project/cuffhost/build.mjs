import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {shoulders} from '../clavicle/load.mjs'
import {prepare} from './index.mjs'

const [home,plan]=process.argv.slice(2)
assert(/^residual-[\w-]+$/.test(plan))
const root=join(home,'cuffhost')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'build-'))
console.log(out)
const records=[]
for(const [i,job] of (await shoulders(home)).entries()){
  const result=await prepare(job.input.candidate,await readFile(join(home,'cufffit',plan,i+'.twist.json')))
  const {bytes,signature,track,changed:corrected,token}=result
  const pivot=track.keys.filter(k=>k.give.radians!==undefined).map(k=>k.tick)
  const changed=track.keys.map(k=>k.tick)
  assert.equal(track.source,job.seal.original)
  await writeFile(join(out,i+'.directorpack'),bytes,{flag:'wx'})
  records.push({source:track.source,signature,token,residual:track.residual,changed,pivot,corrected})
  console.log(i,signature,corrected)
}
await writeFile(join(out,'report.json'),JSON.stringify({source:'host-i402lsz1',control:'host-3ger8pzi',plan,records}),{flag:'wx'})
