import {homedir as reviewHome} from 'node:os'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {openProject} from '../../app/files.js'
import {modify,Session} from '../../sdk/document.js'
import {createRuntime} from '../../sdk/runtime.js'
import {controls,editComposition,limits,liveInputs,lockedEdits,meleeChain,newDefault,runImpactChecks} from './index.js'
import {compare,hash,trace} from './probe.js'

const root=fileURLToPath(new URL('../../',import.meta.url))
const output=reviewHome() + '/Documents/SkillStudioDev/impact/impactcheck'
const baselineDir=process.argv[2]??join(output,'baseline-k6KbqV')
const baseline=JSON.parse(await readFile(join(baselineDir,'baseline.json'),'utf8')) as {
  wasm:string;schema:string;examples:{filename:string;bloom:boolean;entries:{entry:string;sha256:string}[]}[]}
const bytes=await readFile(join(root,'public/runtime.wasm'))
const runtime=await createRuntime(bytes)
const paths=['sdk/document.ts','sdk/model.ts','sdk/runtime.ts','sdk/kit.ts','sdk/loadout.ts',
  'sdk/inputqueue.ts','sdk/fighter.ts','sdk/combat.ts','sdk/board.ts','sdk/graph.ts','app/files.ts']
async function fingerprints(){
  return Object.fromEntries(await Promise.all(paths.map(async f=>[f,hash(await readFile(join(root,f)))])))
}
const before=await fingerprints()
await mkdir(output,{recursive:true})
const dir=await mkdtemp(join(output,'run-'))
const results:{id:string;passed:boolean;evidence?:unknown;error?:string}[]=[]
async function check(id:string,task:()=>unknown|Promise<unknown>){
  try{results.push({id,passed:true,evidence:await task()})}
  catch(error){results.push({id,passed:false,error:error instanceof Error?error.message:String(error)})}
}
async function open(dir:string,filename:string){
  const json=await readFile(join(dir,filename),'utf8')
  return new Session(await openProject(new File([json],filename))).accepted
}

for(const example of baseline.examples){
  const p=await open(baselineDir,example.filename)
  const prefix=example.filename.replace('.skillproject','')
  await check(prefix+'-legacy',async()=>{
    const raw=JSON.parse(await readFile(join(baselineDir,example.filename),'utf8')) as {skills:object[]}
    assert.ok(raw.skills.every(s=>!Object.hasOwn(s,'expression')))
    for(const s of p.skills){
      assert.equal(s.impact,example.bloom)
    }
    for(const saved of example.entries){
      assert.equal(hash(JSON.stringify(trace(runtime,p,saved.entry))),saved.sha256,saved.entry)
    }
    return {bloom:example.bloom,verifiedHistoricalEntries:example.entries.length}
  })
  const opener=example.entries[0].entry
  for(const [entry,node] of [[opener,'arc'],['dart','dart']]){
    await check(prefix+'-'+node,()=>runImpactChecks(runtime,p,entry,node))
  }
  if(opener==='step'){
    await check(prefix+'-movement',()=>runImpactChecks(runtime,p,opener,'step'))
  }
  const response=example.entries[0]
  const passive=example.bloom?'rise':'glint'
  await check(prefix+'-passive',()=>runImpactChecks(runtime,p,response.entry,passive))
  if(prefix==='astral-near'){
    await check('edit-locks-and-deltas',()=>lockedEdits(p))
    await check('new-default',()=>newDefault(runtime))
    await check('schema-limits',()=>limits(p))
    await check('mechanical-controls',()=>controls(runtime,p))
  }
  await check(prefix+'-live-rebind',()=>liveInputs(runtime,p))
  if(prefix.startsWith('astral-')){
    await check(prefix+'-melee-chain',async()=>{
      const {project,...metrics}=meleeChain(runtime,p)
      const filename=prefix+'-melee.skillproject'
      await writeFile(join(dir,filename),JSON.stringify(project,null,2),'utf8')
      const reopened=await open(dir,filename)
      assert.deepEqual(reopened,project)
      compare(trace(runtime,project,'opener'),trace(await createRuntime(bytes),reopened,'opener'))
      return {filename,...metrics}
    })
  }
  await check(prefix+'-compose-reopen',async()=>{
    const {project,entry,secondEntry,summary}=editComposition(runtime,p)
    const filename=prefix+'-edited.skillproject'
    await writeFile(join(dir,filename),JSON.stringify(project,null,2),'utf8')
    const reopened=await open(dir,filename)
    assert.deepEqual(reopened,project)
    const fresh=await createRuntime(bytes)
    for(const id of [entry,secondEntry])compare(trace(runtime,project,id),trace(fresh,reopened,id))
    const next=new Session(reopened)
    const original=next.accepted.skills.find(s=>s.id===entry)!.expression!
    next.propose(modify(next.current,entry,{expression:{...original,shade:'light'}}))
    assert.equal(next.current.skills.find(s=>s.id===entry)!.expression?.shade,'light')
    next.cancel()
    assert.deepEqual(next.current,reopened)
    return {filename,entry,secondEntry,...summary,bytesSha256:hash(await readFile(join(dir,filename)))}
  })
}
const after=await fingerprints()
const sameSources=paths.every(f=>before[f]===after[f])
const passed=results.filter(r=>r.passed).length
const matrix=results.flatMap(r=>{
  const e=r.evidence as {variants?:number;samplesPerVariant?:number}|undefined
  return e?.variants&&e.samplesPerVariant?[{variants:e.variants,samples:e.samplesPerVariant}]:[]
})
const report={node:process.version,baselineDir,legacySchema:baseline.schema,baselineWasm:baseline.wasm,
  wasm:hash(bytes),before,after,sameSources,passed,total:results.length,
  isolationComparisons:matrix.reduce((n,e)=>n+e.variants,0),
  comparedTimes:matrix.reduce((n,e)=>n+e.variants*e.samples,0),results}
await writeFile(join(dir,'results.json'),JSON.stringify(report,null,2),'utf8')
for(const result of results.filter(r=>!r.passed))console.error(result.id,result.error)
console.log(passed+'/'+results.length,report.isolationComparisons+' comparisons',report.comparedTimes+' sample times',dir)
if(!sameSources)console.error('SDK changed during run')
if(passed!==results.length||!sameSources)process.exitCode=1
