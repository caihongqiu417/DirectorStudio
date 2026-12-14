import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {sha,bytesOf} from '../pack.mjs'
import {reviewedRetreatCopy} from '../retreat/retreat.mjs'
import {fromPackage,savePackage} from '../browser.mjs'
import {renderStage} from '../landing/runtime.mjs'
import {choose,choices} from '../model.mjs'

const read=async(root,name)=>JSON.parse(await readFile(join(root,name+'.json'),'utf8'))
const child=(parent,name)=>{
  assert(/^[a-z]+-[\w-]+$/.test(name))
  return join(parent,name)
}
const mm=(x,y)=>1000*Math.hypot(...x.map((v,i)=>v-y[i]))
export async function withdraw({lib,ref,i,take,pack,R}){
  const guide=take.native.angle
  const root=join(ref,'..')
  const proof=(await read(ref,'verified')).find(x=>x.label===String(i))
  assert(proof.reverse===take.frames.length&&proof.copy===pack.signature)
  const audit=await read(child(root,proof.audit),String(i))
  const plan=(await read(child(root,audit.selected),'report'))[i]
  const prior=await readFile(join(lib,i+'.directorpack'))
  assert.equal(guide.copy,plan.source)
  assert.equal(await sha(await reviewedRetreatCopy(prior,plan,audit)),pack.signature)
  assert.equal(proof.states,audit.states)
  const verified=async type=>{
    const bytes=await readFile(join(ref,i+'.'+type+'.json'))
    assert.equal(await sha(bytes),proof[type])
    return JSON.parse(bytes)
  }
  const {frames}=await verified('actors'),{states}=await verified('states')
  const {edit}=plan
  const cue=pack.doc.handoffs.find(h=>h.id===edit.cueId)
  assert.equal(cue.receiver,edit.actor)
  assert.equal(cue.receiverHand,edit.side)
  const joints=(actors)=>actors.find(a=>a.id===edit.actor).joints
  const effect={focus:plan.peak,otherMm:audit.maxOtherWristShiftMm,footMm:0,pelvisMm:0}
  const held=guide.held.map(({position,rotation,actors:baseline},tick)=>{
    const {actors}=frames[tick]
    const {row}=states[tick],p=row.position,q=row.rotation
    assert.deepEqual(position,[-p.x,p.y,p.z])
    assert.deepEqual(rotation,[q.x,-q.y,-q.z,q.w])
    assert.deepEqual(actors.filter(a=>a.id!==edit.actor),baseline.filter(a=>a.id!==edit.actor))
    const a=joints(baseline),b=joints(actors)
    effect.footMm=Math.max(effect.footMm,...['LeftFoot','RightFoot'].map(k=>mm(a[k],b[k])))
    effect.pelvisMm=Math.max(effect.pelvisMm,mm(a.Pelvis,b.Pelvis))
    return {tick,position,rotation,actors}
  })
  const metrics=audit.rows.map(({before,after,tick})=>{
    const r=audit.receiverIndex
    assert.equal(after[r].actor,edit.actor)
    assert.equal(after[r].side,edit.side)
    const give=after.find(x=>x.actor===cue.giver&&x.side===cue.giverHand).bend
    return {tick,shift:0,turn:0,oldGive:give,give,oldReceive:before[r].bend,receive:after[r].bend}
  })
  const composite={...guide.edit,receiver:[...(guide.edit.receiver??[]),...edit.keys]}
  const retreat={source:plan.source,copy:plan.copy,edit:composite,held,metrics,effect,
    exchange:cue.frame,fps:pack.doc.fps,sweep:{...guide.sweep,copy:plan.copy},clear:true}
  take.native.retreat={...retreat,evidence:await sha(bytesOf(retreat))}
  const plain=await fromPackage(prior,'angle.directorpack',[take])
  const result=choose(plain.source,choices(plain.source).find(x=>x.action==='retreat'))
  const cache=await renderStage(result,R)
  assert.equal(await sha(await savePackage(result,cache)),plan.copy)
  const base=await renderStage(plain.source,R)
  for(const [t,frame] of cache.frames.entries()){
    assert.deepEqual(frame.meshPoses,base.frames[t].meshPoses)
    if(!audit.changed.includes(t))assert.deepEqual(frame.actors,base.frames[t].actors)
  }
  return {retreat:plan.copy,focus:effect.focus,windows:audit.changed,impact:effect}
}
