// Compare output opened in the actual CPU Player with the exact same frames
// from the offline editor. No game runtime is shipped with these checks.
import {join} from 'node:path'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {Quaternion} from 'three'
import R from '@dimforge/rapier3d-compat'
import {fromPackage,savePackage} from '../browser.mjs'
import {sha} from '../pack.mjs'
import {renderStage} from './runtime.mjs'
const [folder,web,capture,solo]=process.argv.slice(2)
const read=async(dir,file)=>JSON.parse(await readFile(join(dir,file+'.json'),'utf8'))
const report=await read(capture,'report')
const root=await mkdtemp(join(folder,'../readcheck-'))
console.log(root)
await R.init()
const original=await read(folder,'report')
const work=await read(web,'result')
assert.deepEqual(work.errors,[])
const library=await Promise.all(original.map(r=>read(folder,r.i+'.original.take')))
library.push(JSON.parse(await readFile(solo,'utf8')))
const summary=[]
for(const [k,name] of ['solo-base','solo',...original.map(r=>r.i+'-landing')].entries()){
  const bytes=await readFile(join(web,name+'.directorpack'))
  assert.equal(report[k].sha,await sha(bytes))
  const native=await read(capture,k+'.unity')
  const opened=await fromPackage(bytes,name+'.directorpack',library,{landing:k!==0})
  const {source}=opened
  const cache=await renderStage(source,R)
  opened.validate(cache)
  assert.equal(await sha(await savePackage(source,cache)),report[k].sha)
  assert.equal(native.duration,cache.frames.length)
  assert.equal(native.fps,cache.fps)
  const {start,id}=source.native.active
  const prop=native.props.find(v=>v.id===id)
  const pos=p=>[-p.x,p.y,p.z]
  const distance=(a,b)=>1000*Math.hypot(...a.map((n,i)=>n-b[i]))
  let maxPositionMm=0,maxDegrees=0,maxJointMm=0,joints=0
  for(const f of cache.frames){
    const t=f.tick
    for(const actor of native.actors){
      const rig=f.actors.find(a=>a.id===actor.id)?.joints
      for(const [index,key] of actor.joint.entries()){
        if(!rig?.[key])continue
        const at=actor.points[t*actor.joint.length+index]
        maxJointMm=Math.max(maxJointMm,distance(pos(at),rig[key]))
        joints++
      }
    }
    if(t<start)continue
    const expected=f.meshPoses.find(b=>b.id===id)
    const r=prop.rotations[t]
    const q=new Quaternion(r.x,-r.y,-r.z,r.w).normalize()
    maxPositionMm=Math.max(maxPositionMm,distance(pos(prop.positions[t]),expected.position))
    maxDegrees=Math.max(maxDegrees,q.angleTo(new Quaternion(...expected.rotation).normalize())*180/Math.PI)
  }
  const info={name,hash:report[k].sha,start,frames:native.duration,joints,maxJointMm,maxPositionMm,maxDegrees,
    impact:cache.landing?.first??null,lowest:cache.landing?.lowest??null}
  console.log(info)
  assert(maxPositionMm<.001&&maxDegrees<.001&&joints>0&&maxJointMm<.001)
  if(k===1){
    const prior=await read(capture,'0.unity')
    assert.deepEqual(native.actors,prior.actors)
    for(const field of ['positions','rotations','scales'])
      assert.deepEqual(prop[field].slice(0,start),prior.props.find(v=>v.id===id)[field].slice(0,start))
    assert.equal(report[k].sha,work.clips.find(c=>c.role==='solo').copy)
  }
  if(k>1){
    assert.equal(report[k].sha,original[k-2].copy)
  }
  summary.push(info)
}
await writeFile(join(root,'report.json'),JSON.stringify(summary,null,2),{flag:'wx'})
