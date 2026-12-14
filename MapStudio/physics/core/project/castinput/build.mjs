import {join,dirname,resolve} from 'node:path'
import {readFile,writeFile,mkdir,mkdtemp,realpath} from 'node:fs/promises'
import {prepare} from './index.mjs'
import assert from 'node:assert/strict'
const [home,...sources]=process.argv.slice(2)
assert(sources.length&&sources.every(p=>p.endsWith('.director')))
const area=join(home,'castinput')
await mkdir(area,{recursive:true})
const dir=await mkdtemp(join(area,'build-'))
console.log(dir)
const entries=[]
for(const [i,name] of sources.entries()){
  const raw=await readFile(name),root=await realpath(dirname(name))
  const resolveMedia=async path=>{
    const target=join(root,path)
    assert.equal(await realpath(target),resolve(target))
    return readFile(target)
  }
  const trial=await prepare(raw,resolveMedia)
  assert(!entries.some(p=>p.copy===trial.info.copy))
  // Explicit affirmative test of the in-memory import into an isolated fixture.
  const bytes=await trial.commit(await readFile(name),{token:trial.token,confirm:true})
  await writeFile(join(dir,i+'.directorpack'),bytes,{flag:'wx'})
  const row={...trial.info,token:trial.token}
  entries.push(row)
  console.log(i,row.copy,row.timing)
}
await writeFile(join(dir,'selection.json'),JSON.stringify(entries),{flag:'wx'})
