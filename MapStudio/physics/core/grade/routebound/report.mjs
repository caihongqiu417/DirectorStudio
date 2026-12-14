import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {signature} from './index.mjs'
import {cost} from './cost.mjs'

const [base,name,...cases]=process.argv.slice(2)
if(!cases.length||cases.length%2)throw Error('需要输入目录、片名和成对的版本与复核目录')
const load=async(path,key)=>JSON.parse(await readFile(join(path,key+'.json'),'utf8'))
const source=await load(base,name)
const input=await load(base,name+'.take')
assert.equal(source.source,await signature(input))
const comparisons=[]
for(let i=0;i<cases.length;i+=2){
  const [dir,review]=cases.slice(i,i+2)
  const t=await load(dir,name+'.take'),raw=await load(dir,name)
  assert.equal(raw.source,await signature(t))
  const s=await load(review,'summary'),st=await load(review,'strict')
  const bed=await load(review,'bed'),sustain=await load(review,'sustain')
  for(const result of [s,bed,sustain]){
    assert.equal(raw.source,result.source)
    assert.equal(result.proof,await signature(raw))
  }
  assert.equal(s.quick,false)
  assert.equal(bed.quick,false)
  assert.equal(s.sampled.samples,(t.frames.length-1)*t.systems.rigid.hz/t.fps+1)
  assert.deepEqual(input.systems.rigid.bodies,t.systems.rigid.bodies)
  const meta=t.metadata.routebound
  if(meta){
    assert.equal(meta.source,source.source)
    assert.equal(meta.proof,await signature(source))
  }
  const identity={time:{phase:source.frames.map((_,i)=>i)},plan:t.metadata.deflect?.plan??{axis:[1,0,0]}}
  const movement=cost(source,raw,meta??identity)
  const {proxySteps,directSeparatedSteps,separatedSteps,directSeparations}=s.impulses
  const unsupportedNs=directSeparations.reduce((sum,c)=>sum+c.impulse,0)
  const feet=Object.values(s.soles)
  comparisons.push({source:raw.source,proof:s.proof,frames:t.frames.length,total:s.sampled.samples,
    movement,minimum:s.sampled.closest,boxFloorMM:bed.closest.gapMM,
    contact:{proxySteps,directSeparatedSteps,separatedSteps,unsupportedNs,
      ratio:unsupportedNs/s.impulses.scalarImpulse,loadedMS:sustain.windows.all.loaded.longestMS,
      strictMS:Object.fromEntries([0,1,3,5].map(k=>[k,st[k].longestMS]))},
    minSoleMM:Math.min(...feet.map(f=>f.minGap.mm)),
    supportMM:Math.max(...feet.map(f=>f.maxSupportGap.mm)),driftMM:Math.max(...feet.map(f=>f.maxDrift.mm)),
    crossings:Object.fromEntries(Object.entries(s.crossings).map(([k,v])=>[k,v.length]))})
}
console.log(JSON.stringify(comparisons))
