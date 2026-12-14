// Build the private review catalog from two independent Player readbacks.
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import R from '@dimforge/rapier3d-compat'
import {readPack,sha,bytesOf} from '../pack.mjs'
import {choices,choose} from '../model.mjs'
import {renderStage} from '../landing/runtime.mjs'
import {savePackage,fromPackage} from '../browser.mjs'
import {reviewedAngleCopy} from '../handle/rotation.mjs'

const [lib,dir,handle,out]=process.argv.slice(2).map(p=>resolve(p))
const read=async(p,name)=>JSON.parse(await readFile(join(p,name+'.json'),'utf8'))
const inside=(root,name)=>{
  assert(/^[a-z]+-[\w-]+$/.test(name))
  return join(root,name)
}
await mkdir(out,{recursive:true})
const dest=await mkdtemp(join(out,'library-'))
console.log(dest)
const write=(name,data)=>writeFile(join(dest,name+'.json'),bytesOf(data),{flag:'wx'})
const proof=await read(dir,'verified'),report=[]
await R.init()
for(const entry of await read(lib,'report')){
  const {i,copy,start,choice}=entry
  const take=await read(lib,i+'.original.take')
  const check=proof.find(r=>r.label===String(i))
  const audit=await read(inside(handle,check.audit),String(i))
  const folder=inside(handle,audit.copies)
  const plan=(await read(folder,'report'))[i]
  const old=choose(take,choices(take)[choice])
  const base=choose(old,{id:take.native.id,action:'landing'})
  const cache=await renderStage(base,R)
  const raw=await savePackage(base,cache)
  assert.equal(await sha(raw),copy)
  const expected=await reviewedAngleCopy(raw,plan,audit)
  const doc=(await readPack(expected)).doc
  assert.equal(check.copy,await sha(expected))
  assert.equal(check.copy,await sha(await readFile(join(folder,i+'.directorpack'))))
  assert.equal(check.reverse,doc.duration)
  assert.equal(check.fps,doc.fps)
  assert.equal(audit.mesh,check.mesh)
  assert.equal(audit.intervals,doc.duration-1)
  assert.equal(audit.rows.length,doc.duration)
  assert.equal(start,audit.firstFree)
  const cue=doc.handoffs.find(c=>c.id===plan.edit.cueId)
  const hand=(r,who)=>r.find(x=>x.actor===cue[who]&&x.side===cue[who+'Hand']).bend
  const metrics=audit.rows.map(({tick,shift,turn,before,after},t)=>{
    assert.equal(t,tick)
    return {tick,shift,turn,oldGive:hand(before,'giver'),give:hand(after,'giver'),
      oldReceive:hand(before,'receiver'),receive:hand(after,'receiver')}
  })
  assert(metrics[start-1].shift<.001&&metrics[start-1].turn<.001)
  assert(metrics.slice(start).every(r=>r.shift<.001&&r.turn<.001))
  const verified=async type=>{
    const bytes=await readFile(join(dir,i+'.'+type+'.json'))
    assert.equal(await sha(bytes),check[type])
    return JSON.parse(bytes)
  }
  const actors=await verified('actors'),{states}=await verified('states')
  assert.equal(check.states,check.reference)
  assert.equal(actors.copy,plan.copy)
  assert.equal(actors.frames.length,doc.duration)
  const held=actors.frames.slice(0,start).map(({actors,tick},t)=>{
    const {row}=states[t]
    assert.equal(t,tick);assert.equal(row.tick,t)
    const p=row.position,q=row.rotation
    return {tick,actors,position:[-p.x,p.y,p.z],rotation:[q.x,-q.y,-q.z,q.w]}
  })
  const sweep={schema:'cine/sweep@1',model:'linear-corresponding-vertices',copy:plan.copy,fps:doc.fps,
    rows:metrics.map(({tick})=>({tick,pairs:0,handPairs:0,nextPairs:0,nextHandPairs:0,uncertain:0})),events:[]}
  const angle={source:copy,copy:plan.copy,edit:plan.edit,held,metrics,exchange:cue.frame,fps:doc.fps,sweep,clear:true}
  take.native.angle={...angle,evidence:await sha(bytesOf(angle))}
  const opened=await fromPackage(expected,'test.directorpack',[take])
  const result=await renderStage(opened.source,R)
  opened.validate(result)
  assert.equal(result.intervals.issues,0)
  for(let t=start;t<doc.duration;t++){
    const f=result.frames[t],prev=cache.frames[t]
    for(const k of ['actors','flags','details','meshPoses'])
      assert.deepEqual(f[k],prev[k],'松手后的 '+k+' 改变，帧 '+t)
    assert.equal(f.bodies.length,prev.bodies.length)
    for(const [k,b] of f.bodies.entries())for(const field of ['position','rotation']){
      const ref=prev.bodies[k][field]
      assert(Math.hypot(...b[field].map((v,j)=>v-ref[j]))<1e-12)
    }
  }
  assert.equal(await sha(await savePackage(opened.source,result)),plan.copy)
  assert.equal(choices(opened.source).some(o=>['performance','angle'].includes(o.action)),false)
  const broken=structuredClone(result)
  broken.frames[cue.frame].actors=[]
  assert.throws(()=>opened.validate(broken),/持物角度/)
  await assert.rejects(savePackage(opened.source,broken),/持物角度/)
  await write(i+'.original.take',take)
  report.push({...entry,angle:plan.copy,summary:result.angle})
  console.log(i,result.angle)
}
await write('report',report)
