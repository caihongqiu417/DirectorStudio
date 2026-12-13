import {homedir as reviewHome} from 'node:os'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRuntime} from '../../sdk/runtime.js'
import {projectSchema} from '../../sdk/document.js'
import {assassin,makeProject,place,warrior} from '../slotcheck/fixtures.js'
import {hash,trace} from './probe.js'

const root=fileURLToPath(new URL('../../',import.meta.url))
const output=reviewHome() + '/Documents/SkillStudioDev/impact/impactcheck'
await mkdir(output,{recursive:true})
const dir=await mkdtemp(join(output,'baseline-'))
const bytes=await readFile(join(root,'public/runtime.wasm'))
const runtime=await createRuntime(bytes)
const examples=[]
for(const content of [warrior,assassin]){
  for(const [distance,standing] of [[1,'near'],[9,'far']] as const){
    const bloom=standing==='near'
    const seed=place(makeProject(content),distance)
    const source={...seed,skills:seed.skills.map(s=>{
      const historic={...s,impact:bloom}
      Reflect.deleteProperty(historic,'expression')
      return historic
    })}
    const p=projectSchema.parse(source)
    const filename=content.rig+'-'+standing+'.skillproject'
    await writeFile(join(dir,filename),JSON.stringify(source,null,2),'utf8')
    const entries=[]
    for(const entry of [content.opener,'dart']){
      const record=trace(runtime,p,entry)
      assert.ok(record.castLog.length)
      entries.push({entry,span:record.span,casts:record.castLog.map(c=>c.id),
        contacts:record.castLog.flatMap(c=>c.contacts.map(v=>({id:c.id,target:v.target,time:c.start+v.time}))),
        samples:record.samples.length,sha256:hash(JSON.stringify(record))})
    }
    examples.push({filename,bloom,entries})
  }
}
const evidence={wasm:hash(bytes),schema:hash(await readFile(join(root,'sdk/document.ts'))),examples}
await writeFile(join(dir,'baseline.json'),JSON.stringify(evidence,null,2),'utf8')
console.log(dir,examples.length+' old projects',examples.reduce((n,p)=>n+p.entries.length,0)+' playbacks')
