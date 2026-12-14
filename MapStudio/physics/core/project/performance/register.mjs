import assert from 'node:assert/strict'
import {join,resolve,basename} from 'node:path'
import {mkdtemp,readFile,writeFile} from 'node:fs/promises'
import R from '@dimforge/rapier3d-compat'
import {choices,choose} from '../model.mjs'
import {savePackage,saveArmTrack} from '../browser.mjs'
import {sha,bytesOf} from '../pack.mjs'
import {renderStage} from '../landing/runtime.mjs'

const [source,dir]=process.argv.slice(2).map(x=>resolve(x))
const read=async(folder,name)=>JSON.parse(await readFile(join(folder,name+'.json'),'utf8'))
const group=await read(dir,'report')
const local=name=>{
  assert(/^[a-z]+-[a-zA-Z0-9_-]+$/.test(name))
  return join(dir,'..',name)
}
const audit=local(group.audit),run=local(group.source),tracks=local(group.tracks)
const summary=await read(audit,'report')
assert.equal(summary.both,basename(run))
assert.equal(summary.tracks,basename(tracks))
const out=await mkdtemp(join(dir,'../library-'))
console.log(out)
const write=async(name,obj)=>writeFile(join(out,name+'.json'),bytesOf(obj),{flag:'wx'})
await R.init()
const world=p=>[-p.x,p.y,p.z]
const reports=[]
for(const entry of await read(source,'report')){
  const {i,choice,copy,start}=entry
  const take=await read(source,i+'.original.take')
  const r=group.clips.find(r=>r.id===String(i))
  const a=await read(audit,String(i))
  const digits=await read(dir,i+'.joints')
  const clip=await read(tracks,i+'.combined')
  const bytes=await readFile(join(run,i+'.states.json'))
  const {states}=JSON.parse(bytes)
  assert.equal(await sha(bytes),r.states)
  assert.equal(await sha(await readFile(join(dir,i+'.joints.json'))),r.sha)
  assert.equal(await sha(bytesOf(clip)),r.track)
  assert.equal(await sha(await readFile(join(run,i+'.directorpack'))),copy)
  assert([r,clip,digits,a].every(v=>v.copy===copy))
  assert([a,digits].every(v=>v.track===r.track&&v.layer===digits.layer))
  assert(a.propAndOtherHandsExact&&a.rewindGeometry&&a.undo)
  assert.equal(clip.actor,digits.actor)
  assert.equal(clip.side,digits.side)
  assert.equal(clip.fps,take.fps)
  assert.equal(clip.lastHeld,start-1)
  const n=take.frames.length
  for(const seq of [states,digits.frames,clip.frames,a.rows])assert.equal(seq.length,n)
  const rows=[]
  for(let tick=0;tick<n;tick++){
    const {arm,row}=states[tick],p=digits.frames[tick],rec=a.rows[tick],control=clip.frames[tick]
    assert([row,p,rec,control].every(f=>f.tick===tick))
    assert.equal(p.joints.length,15)
    const points=p.joints.map((point,k)=>{
      assert.equal(point.id,Math.floor(k/3)+'.'+k%3)
      assert(world(point).every(Number.isFinite))
      return world(point)
    })
    if(!control.armActive&&!control.fingers.active)continue
    const h=row.hands.find(h=>h.actor===clip.actor&&h.hand===clip.side)
    const q=h.rotation
    rows.push({tick,elbow:world(arm.elbow),wrist:world(arm.wrist),palm:world(h.palm),
      rotation:[q.x,-q.y,-q.z,q.w],points,before:rec.before,both:rec.both})
  }
  assert.deepEqual(rows.map(r=>r.tick),a.changed)
  const checked=await read(audit,i+'.both.sweep')
  assert.equal(checked.length,n-1)
  assert(checked.every((v,t)=>v.tick===t&&v.rows.length===0))
  const sweep={schema:'cine/sweep@1',model:'linear-corresponding-vertices',copy,fps:clip.fps,
    rows:states.map((_,tick)=>({tick,pairs:0,handPairs:0,nextPairs:0,nextHandPairs:0,uncertain:0})),events:[]}
  take.native.combined={track:r.track,clip,rows,sweep,evidence:await sha(bytesOf([rows,sweep]))}
  const base=choose(take,choices(take)[choice])
  const hull=choose(base,{action:'landing',id:base.native.id})
  const candidate=choose(hull,{action:'performance',id:hull.native.id})
  const original=await renderStage(hull,R),result=await renderStage(candidate,R)
  assert.deepEqual(original.frames.map(f=>f.meshPoses),result.frames.map(f=>f.meshPoses))
  assert.deepEqual(original.intervals,result.intervals)
  assert.equal(await sha(await savePackage(candidate,result)),copy)
  assert.equal(await sha(await saveArmTrack(candidate,result)),r.track)
  for(let t=0;t<n;t++){
    const same=JSON.stringify(result.frames[t].actors)===JSON.stringify(original.frames[t].actors)
    assert.equal(!same,a.changed.includes(t))
  }
  await write(i+'.original.take',take)
  console.log(i,result.performance,r.track)
  reports.push({...entry,track:r.track,changed:a.changed,exchange:clip.exchange})
}
assert(reports.length>0)
await write('report',reports)
