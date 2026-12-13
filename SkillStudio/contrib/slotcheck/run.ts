import {homedir as reviewHome} from 'node:os'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {openProject} from '../../app/files.js'
import {modify,projectSchema,Session} from '../../sdk/document.js'
import {createRuntime} from '../../sdk/runtime.js'
import {place,play} from './fixtures.js'
import {composedCase,observeFinishFork,readFrames,replay,runSlotChecks} from './index.js'

const root=fileURLToPath(new URL('../../',import.meta.url))
const output=reviewHome() + '/Documents/SkillStudioDev/loadout/slotcheck'
const files=['public/runtime.wasm','sdk/loadout.ts','sdk/document.ts','sdk/kit.ts',
  'sdk/graph.ts','sdk/board.ts','sdk/runtime.ts','app/files.ts']
const sha=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex')
async function fingerprints(){
  return Object.fromEntries(await Promise.all(files.map(async name=>
    [name,sha(await readFile(join(root,name)))] as const)))
}
const before=await fingerprints()
const bytes=await readFile(join(root,'public/runtime.wasm'))
const runtime=await createRuntime(bytes)
const checks=runSlotChecks(runtime)
await mkdir(output,{recursive:true})
const dir=await mkdtemp(join(output,'run-'))
for(const fps of [24,30,60] as const){
  for(const [standing,z] of [['near',1],['far',9]] as const){
    const id='reopen-'+fps+'-'+standing
    try{
      const {project,entry}=composedCase(runtime)
      const session=new Session({...place(project,z),fps})
      const edited=modify(session.accepted,entry,{name:'先把光送出去',release:.75})
      session.propose(edited)
      session.cancel()
      assert.equal(session.current.skills.find(s=>s.id===entry)!.release,.5)
      session.propose(edited)
      session.accept()
      const filename=id+'.skillproject'
      const encoded=JSON.stringify(projectSchema.parse(session.accepted),null,2)
      await writeFile(join(dir,filename),encoded,'utf8')
      const raw=await readFile(join(dir,filename),'utf8')
      const reopened=new Session(await openProject(new File([raw],filename))).accepted
      assert.deepEqual(reopened,session.accepted)
      const live=play(runtime,session.accepted,entry)
      const fresh=await createRuntime(bytes)
      const again=play(fresh,reopened,entry)
      assert.deepEqual(again.casts,live.casts)
      assert.deepEqual(readFrames(again,fps),readFrames(live,fps))
      const evidence=replay(fresh,reopened,entry)
      checks.push({id,passed:true,evidence:{...evidence,entry,filename,contentSha256:sha(raw)}})
    }catch(error){
      checks.push({id,passed:false,error:error instanceof Error?error.message:String(error)})
    }
  }
}
let finishFork
try{
  const {project,...observation}=observeFinishFork(runtime)
  const filename='finish-fork.skillproject'
  await writeFile(join(dir,filename),JSON.stringify(project,null,2),'utf8')
  finishFork={...observation,filename}
  console.log('Finish fork',finishFork.joined?'composed':finishFork.problem)
}catch(error){
  checks.push({id:'finish-fork-controls',passed:false,error:error instanceof Error?error.message:String(error)})
}
const after=await fingerprints()
const unchanged=files.every(f=>before[f]===after[f])
const failures=checks.filter(c=>!c.passed)
await writeFile(join(dir,'results.json'),JSON.stringify({before,after,unchanged,
  node:process.version,passed:checks.length-failures.length,total:checks.length,checks,finishFork},null,2),'utf8')
for(const c of checks)console.log(c.passed?'PASS':'FAIL',c.id,c.error??'')
console.log(checks.length-failures.length+'/'+checks.length,dir)
if(!unchanged)console.error('SDK files changed during the run. Repeat to measure one revision.')
if(failures.length||!unchanged)process.exitCode=1
