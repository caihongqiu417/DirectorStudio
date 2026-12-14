import {readFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {rehearse} from './index.mjs'

const [home,source,parent,poles,twist]=process.argv.slice(2)
assert([source,parent,poles].every(x=>typeof x==='string'&&/^[\w-]+$/.test(x)))
const base=join(home,'exchangehost',source),prev=join(home,'exchange',parent),fit=join(home,'armplane',poles)
const before=JSON.parse(await readFile(join(base,'receipt.json')))
const receipt=JSON.parse(await readFile(join(prev,'receipt.json')))
assert.equal(receipt.length,before.length)
const area=join(home,'swivel')
await mkdir(area,{recursive:true})
const dir=await mkdtemp(join(area,'build-'))
console.log(dir)
const records=[]
for(const [i,stamp] of receipt.entries()){
  const read=ext=>readFile(join(prev,i+'.'+ext))
  const input={world:await read('world.json'),states:await read('states.json'),
    poles:await readFile(join(fit,i+'.pole.json'))}
  if(twist){
    assert(/^[\w-]+$/.test(twist))
    input.twist=await readFile(join(home,'twistplane',twist,i+'.twist.json'))
  }
  const {bytes,signature,token,track,changed:pivot}=await rehearse(await read('directorpack'),stamp,input)
  assert.equal(track.source,before[i].copy)
  const changed=track.keys.map(k=>k.tick)
  records.push({source:track.source,parent:track.parent,signature,token,plan:track.plan,changed,pivot,calibration:track.calibration})
  await writeFile(join(dir,i+'.directorpack'),bytes,{flag:'wx'})
  console.log(i,signature,pivot.length,changed.length)
}
await writeFile(join(dir,'report.json'),JSON.stringify({source,parent,poles,twist,records}),{flag:'wx'})
