// Offline rebasing. Use the SDK itself to test the candidate, never save a package.
import {mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from 'three'
import {readPack,sha,bytesOf} from '../pack.mjs'
import {rehearse} from '../exchange/index.mjs'
import {armSample,steer,target} from '../exchange/solver.mjs'

const [home,name='route-0g3xxrw2',digest='6773b57522717aa3c014874b921e2c2a48a681eda91f066eccf2b4454e0bf2b5']=process.argv.slice(2)
assert(/^[\w-]+$/.test(name))
const area=join(home,'fadewrist'),plan=join(area,name)
const out=await mkdtemp(join(area,'targets-'))
console.log(out)
async function checked(folder,file,token){
  const bytes=await readFile(join(folder,file))
  assert.equal(await sha(bytes),token,file)
  return bytes
}
const inputs=[]
for(const [path,seal] of [
  ['casttrial/host-u5cq_o3x','762b5c27e84c39e466ff42a82430f27529aeaf3f58afa04b3a1ab98e27a64516'],
  ['castfade/host-8d4s4ww6','bcb01522dedb6c08dd221bb57f3bdc358e6ba1b7c3a09bc10706b0e86fdd5757']
]){
  const dir=join(home,path)
  inputs.push({dir,path,seal,receipt:JSON.parse(await checked(dir,'receipt.json',seal))})
}
const records=[]
const roles=['giver','receiver']
const minus=(u,v)=>u.map((x,i)=>x-v[i])
const add=(u,v)=>u.map((x,i)=>x+v[i])
const mm=v=>Math.hypot(...v)*1000
const vec=p=>new Vector3(...p)
const rot=q=>new Quaternion(...q).normalize()
const deg=(a,b)=>a.angleTo(b)*180/Math.PI
const peaks=rows=>Object.fromEntries(Object.keys(rows[0]).map(key=>{
  const values=rows.map(r=>r[key]),value=Math.max(...values)
  return [key,{tick:values.indexOf(value),value}]
}))
function pose(arm,finger,prev){
  const {upper:a,lower:b,hand:c}=arm
  const relative=rot(b.q).invert().multiply(rot(c.q))
  const elbow=rot(a.q).invert().multiply(rot(b.q))
  const metrics={wristMm:prev?mm(minus(c.p,prev.c.p)):0,elbowMm:prev?mm(minus(b.p,prev.b.p)):0,
    wristDeg:prev?deg(prev.relative,relative):0,elbowDeg:prev?deg(elbow,prev.elbow):0,
    bendDeg:vec(minus(c.p,b.p)).angleTo(vec(finger))*180/Math.PI}
  return {relative,elbow,c,b,metrics}
}
function projected(a,b,q){
  return vec(minus(b.p,a.p)).applyQuaternion(rot(a.q).invert()).applyQuaternion(rot(q)).toArray()
}
for(const {case:k,sha:routeSha} of JSON.parse(await checked(plan,'summary.json',digest))){
  const route=JSON.parse(await checked(plan,k+'.route.json',routeSha))
  assert.equal(route.offline,true)
  const captures=[]
  for(const {receipt,dir} of inputs){
    const seal=receipt[k]
    const read=ext=>checked(dir,k+'.'+ext,seal.files[ext])
    const source=await checked(dir,k+'.directorpack',seal.copy)
    const states=await read('states.json'),world=await read('world.json')
    captures.push({seal,source,states,world,frames:JSON.parse(world).frames})
  }
  const [trial,fade]=captures
  assert.equal(trial.seal.copy,fade.seal.copy)
  assert.deepEqual(route.source,fade.seal)
  const {doc}=await readPack(trial.source),[cue]=doc.handoffs
  assert(!cue.holdTrack)
  const frames=[],world=[],stats={}
  for(let tick=0;tick<doc.duration;tick++){
    frames.push({tick})
    world.push({tick})
  }
  for(const role of roles){
    const filtered=route.trials.filter(r=>r.role===role)
    assert.equal(filtered.length,1)
    const [{window:[lo,hi],wristDeltaMm}]=filtered
    assert.equal(wristDeltaMm.length,doc.duration)
    const side=cue[role+'Hand'],active=[],changed=[],limits=[]
    const history=[[],[],[]]
    for(const {tick} of frames){
      const [actor,after]=captures.map(({frames})=>{
        assert.equal(frames[tick].tick,tick)
        const match=frames[tick].actors.filter(a=>a.id===cue[role])
        assert.equal(match.length,1)
        return match[0]
      })
      const [base,weighted]=[actor,after].map(a=>armSample(a,side))
      const from=target(base.hand.p),ref=target(weighted.hand.p)
      const fadeDelta=wristDeltaMm[tick].map(x=>x*.001)
      const goal=add(ref,fadeDelta)
      const delta=minus(goal,from)
      if(mm(minus(from,ref))>0)changed.push(tick)
      if(tick<=lo||tick>=hi||tick===cue.frame){
        assert.equal(mm(delta),0,'fixed endpoint or unplanned movement')
        assert.equal(mm(fadeDelta),0)
      }
      if(mm(delta)>0)active.push(tick)
      const {pose:arm,degrees,elbowMM}=steer(base,target(delta))
      const finger=actor.joints.find(b=>b.name===side+'Middle1').position
      const dir=minus(target([finger.x,finger.y,finger.z]),base.hand.p)
      for(const [index,p] of [base,weighted,arm].entries()){
        const prev=history[index].at(-1)
        history[index].push(pose(p,dir,prev))
      }
      const b=add(base.upper.p,projected(base.upper,base.lower,arm.upper.q))
      const c=add(b,projected(base.lower,base.hand,arm.lower.q))
      const fkMm=Math.max(mm(minus(b,arm.lower.p)),mm(minus(c,arm.hand.p)),mm(minus(c,target(goal))))
      assert(fkMm<.01)
      const reach=mm(minus(base.upper.p,base.lower.p))+mm(minus(base.lower.p,base.hand.p))
      limits.push({trialDeltaMm:mm(delta),fadeDeltaMm:mm(fadeDelta),fkMm,elbowMM,
        rotationDeg:Math.max(...degrees),handDiffDeg:deg(rot(base.hand.q),rot(weighted.hand.q)),
        reachMarginMm:reach-mm(minus(base.upper.p,arm.hand.p))})
      frames[tick][role+'Delta']=delta
      world[tick][role]={trial:from,fade:ref,goal,trialDelta:delta,fadeDelta,fkMm}
    }
    const [trialPeak,fadePeak,forecast]=history.map(series=>peaks(series.map(x=>x.metrics)))
    const peak=peaks(limits)
    delete peak.reachMarginMm
    const reachMinMm=Math.min(...active.map(t=>limits[t].reachMarginMm))
    stats[role]={window:[lo,hi],active,changed,trialPeak,fadePeak,forecast,reachMinMm,peak}
  }
  const data=bytesOf({copy:trial.seal.copy,frames})
  const exercise=await rehearse(trial.source,trial.seal,{target:data,states:trial.states,world:trial.world})
  const record={case:k,copy:trial.seal.copy,routeSha,target:exercise.track.plan,
    ticks:exercise.track.keys.map(v=>v.tick),stats}
  const detail=bytesOf({offline:true,units:'Unity world xyz m',trial:trial.seal,fade:fade.seal,
    target:record.target,routeSha,frames:world})
  record.wrist=await sha(detail)
  await writeFile(join(out,k+'.target.json'),data,{flag:'wx'})
  await writeFile(join(out,k+'.wrist.json'),detail,{flag:'wx'})
  records.push(record)
  console.log(k,record.target,record.ticks)
}
await writeFile(join(out,'report.json'),bytesOf({offline:true,name,digest,
  inputs:inputs.map(({path,seal})=>({path,seal})),records}),{flag:'wx'})
