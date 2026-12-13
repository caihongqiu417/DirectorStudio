import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import {compact,verify} from './run.mjs'
import {proposedBytes,sweepPreview} from './candidate.mjs'
import {sha,readPack} from '../pack.mjs'

const base=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const sweep=join(base,'sweep')
const [check,readback]=process.argv.slice(2)
assert(/^check-[\w-]+$/.test(check)&&/^reopen-[\w-]+$/.test(readback))
const load=async(dir,key)=>JSON.parse(await readFile(join(sweep,dir,key+'.json'),'utf8'))
const {candidate}=await load(readback,'source')
assert(/^candidate-[\w-]+$/.test(candidate))
const run=await load(readback,'run')
assert(run.nullGfx&&run.rewindChecked)
const output=await mkdtemp(join(sweep,'pass-'))
console.log(output)
const save=(name,doc)=>writeFile(join(output,name+'.json'),JSON.stringify(doc),{flag:'wx'})
const mm=(p,q)=>1000*Math.hypot(...['x','y','z'].map(k=>p[k]-q[k]))
const deg=(p,q)=>{
  const unit=q=>{
    const v=[q.x,q.y,q.z,q.w],s=Math.hypot(...v)
    return v.map(x=>x/s)
  }
  const [a,b]=[p,q].map(unit)
  const chord=sign=>Math.hypot(...a.map((x,i)=>x+sign*b[i]))
  return (720/Math.PI)*Math.asin(Math.min(1,chord(-1)/2,chord(1)/2))
}
const deltas=(a,b,j)=>{
  const [x,y]=[a,b].map(item=>item.row.hands[j])
  return {elbowMm:mm(a.elbows[j],b.elbows[j]),palmMm:mm(x.palm,y.palm),wristMm:mm(x.wrist,y.wrist),
    wristDeg:deg(x.rotation,y.rotation),relativeDeg:deg(x.relative,y.relative),bendStep:Math.abs(x.bend-y.bend)}
}
const peak=rows=>Object.fromEntries(Object.keys(rows[0]).map(key=>[key,Math.max(...rows.map(row=>row[key]))]))
for(const [label,copy] of Object.entries(run.inputs)){
  assert(/^early\d$/.test(label))
  const id=label.at(-1)
  const meta=await load(check,id+'.audit')
  assert(/^[\w-]+$/.test(meta.folder))
  const plan=await load(candidate,id+'.plan')
  const file=join(sweep,candidate,id+'.directorpack')
  const {doc}=await verify(file,join(sweep,readback,label+'.directorpack'))
  assert.equal(await sha(await readFile(file)),copy)
  assert.equal(plan.copy,copy)
  const baseBytes=await readFile(join(base,'review08',id+'-avoid.directorpack'))
  const pack=await readPack(baseBytes)
  assert.equal(meta.copy,pack.signature)
  assert.equal(meta.copy,plan.source)
  assert.equal(await sha(await proposedBytes(baseBytes,plan)),copy)
  assert.deepEqual(sweepPreview(pack.doc,plan.edits),doc)
  const states=(await load(readback,label+'.states')).states
  const before=JSON.parse(await readFile(join(base,'early',meta.folder,label+'-after.states.json'),'utf8')).states
  const cue=doc.handoffs[0]
  const j=meta.order.indexOf(cue.receiver+'.'+cue.receiverHand)
  assert(j>=0&&j<4)
  assert.equal(states.length,doc.duration)
  assert.equal(states.length,before.length)
  const changed=[]
  for(const [tick,after] of states.entries()){
    const old=before[tick]
    assert.equal(after.row.tick,tick)
    for(const k of ['give','shoulders'])assert.deepEqual(after[k],old[k])
    const without=r=>r.filter((_,i)=>i!==j)
    assert.deepEqual(without(after.elbows),without(old.elbows))
    const rest=s=>({...s.row,hands:without(s.row.hands)})
    assert.deepEqual(rest(old),rest(after))
    const same=s=>[s.row.hands[j],s.elbows[j],s.take]
    if(JSON.stringify(same(old))!==JSON.stringify(same(after))){
      assert(tick!==cue.frame&&tick<cue.carryEnd-1)
      assert(plan.edits.some(({key:k})=>tick>k.start&&tick<k.start+k.fadeIn+k.hold+k.fadeOut-1))
      changed.push(tick)
    }
  }
  const series=states=>peak(states.slice(1).map((r,i)=>({...deltas(states[i],r,j),bend:r.row.hands[j].bend})))
  const intervals=(await readFile(join(sweep,readback,label+'.jsonl'),'utf8')).trim().split(/\r?\n/).map(s=>JSON.parse(s))
  const record=compact(intervals,meta.order,copy,doc.fps,doc.duration)
  const report={source:plan.source,copy,candidate,readback,check,changed,propAndOtherHandsExact:true,rewindChecked:true,
    before:series(before),after:series(states),difference:peak(states.map((r,i)=>deltas(before[i],r,j)))}
  await save(id+'.audit',report)
  await save(id,record)
  console.log(report)
  assert(record.rows.every(r=>!(r.pairs||r.handPairs||r.nextPairs||r.nextHandPairs||r.uncertain)))
}
