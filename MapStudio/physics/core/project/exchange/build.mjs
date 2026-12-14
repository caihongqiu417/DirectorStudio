import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {rehearse} from './index.mjs'

const [home,source,fit,family='exchangefit']=process.argv.slice(2)
assert(['exchangefit','farewell'].includes(family))
assert([source,fit].every(x=>typeof x==='string'&&/^[\w-]+$/.test(x)))
const originals=join(home,'exchangehost',source),proposals=join(home,family,fit)
const manifest=JSON.parse(await readFile(join(originals,'receipt.json')))
const area=join(home,'exchange')
await mkdir(area,{recursive:true})
const out=await mkdtemp(join(area,'build-'))
console.log(out)
const records=[]
for(const [k,receipt] of manifest.entries()){
  const read=ext=>readFile(join(originals,k+'.'+ext))
  const group={states:await read('states.json'),world:await read('world.json'),
    target:await readFile(join(proposals,k+'.target.json'))}
  const {bytes,token,signature,track}=await rehearse(await read('directorpack'),receipt,group)
  await writeFile(join(out,k+'.directorpack'),bytes,{flag:'wx'})
  const changed=track.keys.map(key=>key.tick)
  records.push({source:receipt.copy,signature,token,plan:track.plan,changed})
  console.log(k,signature,changed.length)
}
await writeFile(join(out,'report.json'),JSON.stringify({source,fit,family,records}),{flag:'wx'})
