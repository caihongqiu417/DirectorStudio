import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {captureRelease,sampleRelease} from './release.mjs'
import {readPack} from '../pack.mjs'

const root=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck')
const [source]=process.argv.slice(2)
assert(/^read-[\w-]+$/.test(source))
const input=join(root,source)
const output=await mkdtemp(join(root,'tracks-'))
console.log(output)
const load=async key=>JSON.parse(await readFile(join(input,key+'.json'),'utf8'))
const run=await load('run')
assert(run.nullGfx&&run.rewindChecked&&!run.track)
const vector=q=>[q.x,q.y,q.z,q.w]
function angle(a,b){
  const norm=q=>q.map(x=>x/Math.hypot(...q))
  const x=norm(vector(a)),y=norm(vector(b))
  const chord=sign=>Math.hypot(...x.map((v,j)=>v+sign*y[j]))
  return 720/Math.PI*Math.asin(Math.min(chord(-1),chord(1))/2)
}
for(const [i,copy] of Object.entries(run.inputs)){
  assert(/^\d+$/.test(i))
  const pack=await readPack(await readFile(join(input,i+'.directorpack')))
  assert.equal(copy,pack.signature)
  const {states}=await load(i+'.states')
  const {fps,duration,handoffs}=pack.doc
  const [cue]=handoffs
  const lastHeld=cue.carryEnd-1
  assert(cue.missOnPurpose&&states[lastHeld].row.owner===cue.giver&&!states[lastHeld+1].row.owner)
  const plan=captureRelease({fps,lastHeld,joints:states[lastHeld].fingers.joints})
  assert.equal(states.length,duration)
  let maxAngle=0
  const frames=states.map(({row,fingers},tick)=>{
    assert.equal(tick,row.tick)
    const raw=fingers.joints.map(({id,raw})=>({id,raw}))
    const sample=sampleRelease(plan,tick,raw)
    for(const joint of sample.joints){
      const expected=fingers.joints.find(j=>j.id===joint.id).rotation
      maxAngle=Math.max(maxAngle,angle(expected,joint.rotation))
    }
    return sample
  })
  for(const {row,fingers} of states.toReversed())
    assert.deepEqual(sampleRelease(JSON.parse(JSON.stringify(plan)),row.tick,fingers.joints),frames[row.tick])
  assert(maxAngle<.001)
  await writeFile(join(output,i+'.sdk.json'),JSON.stringify({copy,source,plan,frames,maxAngle}),{flag:'wx'})
  console.log(i,plan.offsets.length,frames.filter(r=>r.active).map(r=>r.tick),maxAngle)
}
