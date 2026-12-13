import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import {createRuntime} from '../../sdk/runtime.js'
import {projectSchema} from '../../sdk/document.js'
import {compileScore,fromProject} from './index.js'
import {edit,extend,keys} from './example.js'

const out=join(homedir(),'Documents','SkillStudioDev','contrib','score')
mkdirSync(out,{recursive:true})
const engine=await createRuntime(readFileSync(new URL('../../public/runtime.wasm',import.meta.url)))
const write=(name:string,data:unknown)=>writeFileSync(join(out,name),JSON.stringify(data,null,2)+'\n')
const read=(name:string)=>JSON.parse(readFileSync(join(out,name),'utf8'))
const {project,moved}=edit()
for(const [name,p,window] of [['before',project,12],['after',project,34],['moved',moved,34]] as const){
  write(name+'.skillproject',p)
  const reopened=projectSchema.parse(read(name+'.skillproject'))
  assert.deepEqual(reopened,p)
  const {score,options}=fromProject(reopened,engine)
  options.inputs!.push(...keys)
  write(name+'.score.json',extend(score,window))
  write(name+'.inputs.json',options)
  const take=compileScore(read(name+'.score.json'),read(name+'.inputs.json'))
  assert.ok(take.ok,JSON.stringify(take.diagnostics))
  write(name+'.events.json',take.events)
  console.log(name,take.end,take.events.map(e=>e.frame+' '+e.node+' @'+e.target).join(' | '))
}
console.log(out)
