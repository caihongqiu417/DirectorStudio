// Exercise replay rejection using temporary, private copies of submitted proof.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFile,writeFile,mkdtemp,mkdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
const [take,source,out]=process.argv.slice(2).map(x=>resolve(x))
const data=JSON.parse(await readFile(source))
await mkdir(out,{recursive:true})
const folder=await mkdtemp(join(out,'refused-'))
const probe=fileURLToPath(new URL('probe.mjs',import.meta.url))
const cases=[
  ['source',p=>p.source='0'.repeat(64),'原作'],
  ['box',p=>p.frames[0].box.position[0]+=.001,'箱轨'],
  ['bone',p=>p.frames[0].joints.Pelvis[1]+=.001,'骨点'],
  ['contacts',p=>p.frames[0].contacts=[{impulse:123}],'接触记录']
]
const results=[]
for(const [name,change,expected] of cases){
  const proof=structuredClone(data)
  change(proof)
  const filename=join(folder,name+'.json')
  await writeFile(filename,JSON.stringify(proof),{flag:'wx'})
  const run=spawnSync(process.execPath,['--v8-pool-size=1',probe,take,filename],{
    encoding:'utf8',maxBuffer:10e6,env:{...process.env,UV_THREADPOOL_SIZE:'1'}})
  assert.equal(run.status,1)
  const message=run.stderr.match(/Error: ([^\n\r]+)/)?.[1]
  assert.ok(message?.includes(expected),message)
  results.push({name,message})
}
await writeFile(join(folder,'result.json'),JSON.stringify(results,null,2),{flag:'wx'})
console.log(folder,results)
