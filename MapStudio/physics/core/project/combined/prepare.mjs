import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {captureCombined,sampleCombined} from './layer.mjs'
import {readPack,sha} from '../pack.mjs'

const base=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
export const area=join(base,'combined')
const vec=(p,q)=>['x','y','z'].map(k=>p[k]-q[k])
const degrees=(u,v)=>180/Math.PI*Math.acos(Math.min(1,Math.max(-1,u.reduce((s,x,i)=>s+x*v[i],0)/(Math.hypot(...u)*Math.hypot(...v)))))
export async function baseline(name){
  assert(/^before-[\w-]+$/.test(name))
  const source=join(area,name)
  const run=JSON.parse(await readFile(join(source,'run.json'),'utf8'))
  assert(run.mode==='before'&&run.nullGfx&&run.rewindGeometry)
  const inputs=[]
  for(const input of run.inputs){
    const k=input.id
    assert(/^\d+$/.test(k))
    const pack=await readPack(await readFile(join(base,'landing','player-IRtCEI',k+'-landing.directorpack')))
    assert.equal(pack.signature,input.copy)
    assert.equal(await sha(await readFile(join(source,k+'.directorpack'))),pack.signature)
    const bytes=await readFile(join(source,k+'.states.json'))
    assert.equal(await sha(bytes),input.states)
    const {states}=JSON.parse(bytes.toString('utf8'))
    const {fps,duration,handoffs}=pack.doc
    assert.equal(handoffs.length,1)
    const cue=handoffs[0]
    const lastHeld=cue.carryEnd-1
    const identity={copy:pack.signature,actor:cue.giver,side:cue.giverHand,cueId:cue.id,exchange:cue.frame,lastHeld,fps,duration}
    assert(cue.missOnPurpose&&states.length===duration&&states[lastHeld].row.owner===cue.giver&&!states[lastHeld+1].row.owner)
    let angleError=0
    const samples=states.map(({arm,fingers,row},tick)=>{
      assert.equal(tick,row.tick)
      const hand=row.hands.find(h=>h.actor===cue.giver&&h.hand===cue.giverHand)
      assert.deepEqual(hand.wrist,arm.wrist)
      assert.deepEqual(hand.rotation,arm.wristRotation)
      // This rig binds its palm to the wrist-middle segment. Check against
      // the Player's actual middle-base bend before using this direction.
      const error=Math.abs(degrees(vec(arm.wrist,arm.elbow),vec(hand.palm,arm.wrist))-hand.bend)
      assert(error<.001)
      angleError=Math.max(angleError,error)
      return {tick,arm,fingers,axisPoint:hand.palm}
    })
    inputs.push({k,input,identity,samples,angleError})
  }
  return inputs
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const source=process.argv[2]
  const data=await baseline(source)
  const out=await mkdtemp(join(area,'tracks-'))
  console.log(out)
  const report={}
  for(const {k,input,identity,samples,angleError} of data){
    const plan=captureCombined({...identity,samples})
    const frames=samples.map(s=>sampleCombined(plan,identity,s))
    assert(plan.requests.length&&frames.some(f=>f.fingers.active))
    const reopened=JSON.parse(JSON.stringify(plan))
    for(const sample of samples.toReversed()){
      assert.deepEqual(sampleCombined(reopened,identity,sample),frames[sample.tick])
      assert.equal(sampleCombined(reopened,identity,sample,{enabled:false}),null)
    }
    const layer=Buffer.from(JSON.stringify(plan))
    const compiled=Buffer.from(JSON.stringify({schema:'cine/arm-track@1',...identity,frames}))
    await writeFile(join(out,k+'.layer.json'),layer,{flag:'wx'})
    await writeFile(join(out,k+'.combined.json'),compiled,{flag:'wx'})
    report[k]={source,copy:input.copy,states:input.states,vertices:input.vertices,angleError,
      layer:await sha(layer),track:await sha(compiled),arm:plan.requests.map(r=>r.tick),
      fingers:frames.filter(f=>f.fingers.active).map(f=>f.tick)}
    console.log(k,report[k].arm,report[k].fingers)
  }
  await writeFile(join(out,'report.json'),JSON.stringify(report),{flag:'wx'})
}
