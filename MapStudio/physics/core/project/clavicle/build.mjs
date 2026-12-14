import assert from 'node:assert/strict'
import {writeFile,readFile,mkdtemp,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {readPack,bytesOf,copyArchive,sha} from '../pack.mjs'
import {fitted} from '../axisverify/load.mjs'
import {ease} from './index.mjs'
import {records} from './measure.mjs'

const [home,plan]=process.argv.slice(2)
assert(/^plan-[\w-]+$/.test(plan))
const area=join(home,'clavicle')
await mkdir(area,{recursive:true})
const build=await mkdtemp(join(area,'build-'))
console.log(build)
const base=join(home,'swivel',fitted.host)
const point=([x,y,z])=>({x,y,z})
const rotation=([x,y,z,w])=>({x,y,z,w})
const items=[]
for(const [i,{chain,proof,options}] of (await records(home)).entries()){
  const raw=await readFile(join(area,plan,i+'-small.json'))
  const saved=JSON.parse(raw)
  const settings={...options,limitDps:576,arcDeg:2,maxShiftMM:6,maxElbowMM:18}
  const data=ease(chain,settings)
  assert.deepEqual(saved,{proof,options:settings,data})
  assert(data.changed.length)
  const pack=await readPack(await readFile(join(base,i+'.directorpack')))
  assert.equal(pack.signature,proof.copy)
  const doc=structuredClone(pack.doc),cue=doc.handoffs[0]
  const track=JSON.parse(cue.holdTrack.slice(69))
  assert.equal(track.schema,'cine/swivel@1')
  const pivot=track.keys.filter(k=>k.give.radians!==undefined).map(k=>k.tick)
  for(const t of data.changed){
    const {collar,upper,lower,hand}=data.poses[t]
    const arm=track.keys.find(k=>k.tick===t).give
    assert(arm.active&&pivot.includes(t)&&t>cue.frame)
    assert.deepEqual(hand,chain[t].hand)
    Object.assign(arm,{lift:true,baseP:point(collar.p),baseQ:rotation(chain[t].collar.q),
      nextBaseQ:rotation(collar.q),nextA:point(upper.p),nextAq:rotation(upper.q),
      nextB:point(lower.p),nextBq:rotation(lower.q)})
  }
  track.schema='cine/clavicle@1'
  track.control=pack.signature
  track.shoulder=await sha(raw)
  const json=bytesOf(track),token=await sha(json)
  assert(json.length<1048507)
  cue.holdTrack='EX3.'+token+'.'+new TextDecoder().decode(json)
  const bytes=await copyArchive(pack,doc)
  const reopened=await readPack(bytes)
  assert.deepEqual(reopened.doc,doc)
  const item={signature:reopened.signature,source:track.source,parent:track.parent,
    control:track.control,shoulder:track.shoulder,token,pivot,changed:track.keys.map(k=>k.tick),lift:data.changed}
  await writeFile(join(build,i+'.directorpack'),bytes,{flag:'wx'})
  console.log(i,item.signature,item.lift)
  items.push(item)
}
await writeFile(join(build,'report.json'),JSON.stringify({source:'host-i402lsz1',parent:'host-h1j4nwdn',
  control:fitted.host,plan,records:items}),{flag:'wx'})
