import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {signature} from './index.mjs'
import {compare} from './measure.mjs'
import {dist} from '../../../actors/math.mjs'

const [name,...pairs]=process.argv.slice(2)
if(!pairs.length||pairs.length%2)throw Error('请给出片名和成对的版本、审核目录')
const read=async(dir,key)=>JSON.parse(await readFile(join(dir,key+'.json'),'utf8'))
const summaries=[]
let source,systems
for(let i=0;i<pairs.length;i+=2){
  const [dir,audit]=pairs.slice(i,i+2)
  const take=await read(dir,name+'.take'),raw=await read(dir,name)
  const [s,b,st,sustain,bounds]=await Promise.all(['summary','bed','strict','sustain','bounds'].map(k=>read(audit,k)))
  const rows=JSON.parse(gunzipSync(await readFile(join(audit,'rows.json.gz'))))
  assert.equal(await signature(take),raw.source)
  const proof=await signature(raw)
  for(const log of [s,b,sustain,bounds]){
    assert.equal(log.source,raw.source)
    assert.equal(log.proof,proof)
  }
  assert(bounds.complete&&!bounds.visibleMismatch.length&&!s.quick)
  assert.equal(rows.length,1+(take.frames.length-1)*s.hz/s.fps)
  source??=raw
  systems??=take.systems
  assert.deepEqual(take.systems,systems)
  if(i){
    assert.equal(take.metadata.legclear.source,source.source)
    assert.equal(take.metadata.legclear.proof,await signature(source))
  }
  const move=compare(source,raw)
  const {proxySteps,directSeparatedSteps,directSeparations,scalarImpulse}=s.impulses
  const separatedNs=directSeparations.reduce((sum,r)=>sum+r.impulse,0)
  const sum=r=>Object.values(r.impulse).reduce((a,b)=>a+b,0)
  const terminal=rows.at(-1)
  const stance=take.metadata.grade.supports.at(-1)
  const interval=rows.filter(r=>r.timeFrame>=stance.start&&r.timeFrame<=stance.end)
  const pairsAtEnd=raw.frames.at(-1).legs[stance.side]
  const peak=interval.reduce((a,b)=>a.gapMM<=b.gapMM?a:b)
  const feet=Object.values(s.soles)
  summaries.push({source:raw.source,proof,move,samples:bounds.samples,
    actorAsset:s.actorAsset,crate:bounds.glb,peak:s.sampled.closest,
    last:{time:terminal.timeFrame,part:terminal.bone,gapMM:terminal.gapMM,
      shinMM:terminal.bones[stance.side+'Shin'],thighMM:terminal.bones[stance.side+'Thigh'],
      driverErrorMM:1000*dist(pairsAtEnd.knee,pairsAtEnd.actualKnee),impulse:terminal.impulse},
    endStance:{...stance,peakMM:peak.gapMM,peakTime:peak.timeFrame,
      impulseNs:interval.reduce((v,r)=>v+sum(r),0),
      lastLoaded:interval.findLast(r=>sum(r)>=sustain.windows.cutoffNs)?.timeFrame??null,
      unsupported:directSeparations.filter(r=>r.timeFrame>=stance.start&&r.timeFrame<=stance.end).length},
    force:{proxySteps,directSeparatedSteps,scalarImpulse,separatedNs,ratio:separatedNs/scalarImpulse,
      loadedMS:sustain.windows.all.loaded.longestMS,
      strictMS:Object.fromEntries([0,1,3,5].map(k=>[k,st[k].longestMS]))},
    boxMM:b.contact.travelXZMM,boxFloorMM:b.closest.gapMM,
    soleMinMM:Math.min(...feet.map(f=>f.minGap.mm)),
    supportMM:Math.max(...feet.map(f=>f.maxSupportGap.mm)),driftMM:Math.max(...feet.map(f=>f.maxDrift.mm)),
    crossings:Object.fromEntries(Object.entries(s.crossings).map(([k,v])=>[k,v.length]))})
}
console.log(JSON.stringify(summaries))
