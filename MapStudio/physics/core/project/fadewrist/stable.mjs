// Use only signed source inputs and write to a fresh directory.
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {sha,bytesOf} from '../pack.mjs'
import {stableRehearsal} from './transport.mjs'

const [home,targets='targets-nuQx9C',digest='fd6465595225b4c872d33db5ccf08130c08f90e98bbf03ea9e4422b73e724d5d']=process.argv.slice(2)
assert(/^[\w-]+$/.test(targets))
const area=join(home,'fadewrist'),dir=join(area,targets),from='casttrial/host-u5cq_o3x'
const out=await mkdtemp(join(area,'stable-'))
console.log(out)
async function checked(path,id){
  const bytes=await readFile(path)
  assert.equal(await sha(bytes),id,path)
  return JSON.parse(bytes)
}
const report=await checked(join(dir,'report.json'),digest)
const base=join(home,from)
const receipt=await checked(join(base,'receipt.json'),'762b5c27e84c39e466ff42a82430f27529aeaf3f58afa04b3a1ab98e27a64516')
const records=[]
for(const item of report.records){
  const {case:k,stats}=item
  assert(['1','2'].includes(k))
  const read=ext=>readFile(join(base,k+'.'+ext))
  const save=(ext,bytes)=>writeFile(join(out,k+'.'+ext),bytes,{flag:'wx'})
  const data=await checked(join(dir,k+'.target.json'),item.target)
  const seal=receipt[k]
  const target=bytesOf({...data,method:'endpoints@1',world:seal.files['world.json'],states:seal.files['states.json'],
    windows:{giver:stats.giver.window,receiver:stats.receiver.window}})
  const files={target,world:await read('world.json'),states:await read('states.json')}
  const result=await stableRehearsal(await read('directorpack'),seal,files)
  const {track,token,signature,bytes,results}=result
  await save('target.json',target)
  await save('directorpack',bytes)
  records.push({case:k,source:seal.copy,signature,token,plan:track.plan,changed:track.keys.map(key=>key.tick),
    wrist:item.target,maxFKmm:Math.max(...results.map(r=>r.fkMm))})
  console.log(records.at(-1))
}
await writeFile(join(out,'report.json'),bytesOf({source:from,targets,digest,records}),{flag:'wx'})
