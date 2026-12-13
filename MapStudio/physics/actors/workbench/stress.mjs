import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {readAcclaim,auditTake} from '../index.mjs'
import {shot,compile} from './model.mjs'

// One extreme edit deliberately places a leg through the authored prop.
// Keep it as a negative control for the editor's overlap indicators.
const {ACTOR_HOME,ACTOR_REPORTS}=process.env
const read=f=>readFileSync(join(ACTOR_HOME,f),'utf8')
const base=shot(JSON.parse(readFileSync(join(ACTOR_REPORTS,'original.json'),'utf8')))
const results=[]
for(const fps of [24,25,30,48,60,24000/1001]){
  const {samples:raw}=readAcclaim(read('14.asf'),read('14_31.amc'),fps)
  const variants=[{height:.3},{height:.48}]
  if(fps===30)variants.push({height:.42,x:-.065,z:.04,yaw:-.15},{height:.48,x:.075,z:-.035,yaw:.14},
    {height:.58,x:.2,z:-.2,yaw:.31,negative:true})
  for(const {negative=false,...values} of variants){
    const edit={...base.edit,...values}
    const clip=compile({...base,raw,fps},edit)
    const a=auditTake({fps,raw:clip.input,config:clip.config,actors:clip.solved.map(joints=>({id:'lead',joints})),
      bodies:raw.map(()=>clip.bodies),channels:clip.channels,events:clip.events})
    const counts={}
    for(const i of a.issues)counts[i.type]=(counts[i.type]??0)+1
    const stats={fps,frames:raw.length,edit,negative,alerts:clip.issues.length,
      maxOverlapMm:Math.max(0,-1000*a.boxes[0].solved.min.value),independent:counts}
    results.push({...stats,issues:a.issues})
    console.log(JSON.stringify(stats))
  }
}
writeFileSync(join(ACTOR_REPORTS,'stress.json'),JSON.stringify(results,null,2))
for(const row of results){
  assert.equal(row.alerts>0,row.negative,JSON.stringify(row.edit))
  assert.equal(row.maxOverlapMm>1,row.negative,JSON.stringify(row.edit))
  if(!row.negative)assert.ok(!row.independent.missedSupport)
}
