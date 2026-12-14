import assert from 'node:assert/strict'
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {loadGuardPair} from '../pushcapture/index.mjs'
import {previewSidestep} from './index.mjs'

const [home,out,...args]=process.argv.slice(2)
const amounts=args.length?args.map(Number):[90,100]
assert.ok(amounts.every(mm=>Number.isFinite(mm)&&mm>0&&mm/1000>0)&&
  new Set(amounts).size===amounts.length,'请提供不重复的正毫米数')
const {before,proof}=await loadGuardPair(home)
assert.equal(before.take.systems.rigid.hz,192)
await mkdir(out,{recursive:true})
const root=await mkdtemp(join(out,'run-'))
console.log(root)
const rows=[]
for(const mm of amounts){
  const offset=[mm/1000,0,0]
  const {project,candidate,errors}=await previewSidestep(before.take,{id:proof.id,offset,signature:before.digest})
  const dir=join(root,String(mm))
  await mkdir(dir)
  await writeFile(join(dir,'preview.take.json'),JSON.stringify(project),{flag:'wx'})
  const row={status:'preview',source:before.file,signature:before.digest,candidate,
    file:mm+'/preview.take.json',id:proof.id,boxId:proof.boxId,mm,offset,errors}
  rows.push(row)
  console.log(mm,candidate)
}
await writeFile(join(root,'manifest.json'),JSON.stringify(rows,null,2),{flag:'wx'})
