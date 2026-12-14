import {join} from 'node:path'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {file} from '../castinput/load.mjs'
import {captures,verified} from '../casttrial/load.mjs'
import {stableRehearsal} from '../fadewrist/transport.mjs'
import {rehearse} from '../exchange/index.mjs'
import {bytesOf,sha} from '../pack.mjs'

const [home,fit]=process.argv.slice(2)
const base=join(home,'casttrial'),host=join(base,captures.host)
const manifest=JSON.parse(await file(join(base,captures.build,'selection.json'),captures.manifest))
const receipts=JSON.parse(await file(join(host,'receipt.json'),captures.stamp))
const area=join(home,'castpath')
await mkdir(area,{recursive:true})
const out=await mkdtemp(join(area,'build-'))
console.log(out)
const rows=[]
for await(const job of verified(home)){
  const {index:i,mode,candidate}=job
  const save=(name,data)=>writeFile(join(out,i+'.'+name),data,{flag:'wx'})
  if(mode==='free'){
    await save('directorpack',candidate)
    rows.push({...manifest[i],base:'castinput'})
    continue
  }
  assert.equal(mode,'axis')
  const target=await readFile(join(fit,i+'.target.json'))
  const stamp=receipts[i]
  const input=k=>file(join(host,i+'.'+k+'.json'),stamp.files[k+'.json'])
  const data={states:await input('states'),world:await input('world'),target}
  const solve=JSON.parse(target).method==='endpoints@1'?stableRehearsal:rehearse
  const result=await solve(candidate,stamp,data)
  const {track}=result
  for(const k of track.keys)assert(k.tick<track.link.frame?!k.give.active:!k.take.active)
  await save('directorpack',result.bytes)
  await save('target.json',target)
  const ticks=track.keys.map(k=>k.tick)
  rows.push({base:'casttrial',timing:job.info.timing,host:captures.host,receipt:captures.stamp,
    source:stamp.copy,copy:result.signature,mode:'free',ticks,token:result.token,fit:await sha(target)})
  console.log(i,result.signature,ticks)
}
await writeFile(join(out,'selection.json'),bytesOf(rows),{flag:'wx'})
