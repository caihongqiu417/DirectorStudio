import assert from 'node:assert/strict'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {scene,createTake} from '../../../../index.mjs'
import {createFloorSampler} from './index.mjs'

const base=process.env.ZAOJING_REVIEW??join(homedir(),'Documents/ZaojingReview')
const root=join(base,'CinePhysics-1213/core/placement/mixed')
const src=process.argv[2]??join(root,'long-f5Cq7s')
await mkdir(join(root,'terrain'),{recursive:true})
const out=await mkdtemp(join(root,'terrain/run-'))
console.log(out)
const save=(name,data)=>writeFile(join(out,name+'.json'),JSON.stringify(data))
const sha=b=>createHash('sha256').update(b).digest('hex')
const path=join(base,'dock-shift01/dressed.zaojing')
const digest=sha(await readFile(path))
const original=await scene.loadScene(path,{exchangePath:join(base,'engines/dock-v2/exchange')})
const frame=scene.sampleScene(original)
const sample=createFloorSampler(original,{frame})
const report={revision:original.revision,coordinates:original.coordinates,sceneSHA256:digest,
  units:{position:'m',normal:'unit vector',summary:'mm'},variants:{}}
const terrain=frame.bodies.find(b=>original.bodies.find(s=>s.id===b.id)?.kind==='terrain')
const skip={noSurface:sample([1e4,0,1e4]),unknown:createFloorSampler(original,{ids:['not-a-floor']})([0,0,0])}
assert.equal(skip.noSurface.reason,'no-floor')
assert.equal(skip.unknown.reason,'unknown-identity')
report.negativeControls=skip

function statistics(rows,key){
  if(!rows.length)return {n:0}
  const vals=rows.map(r=>r[key]*1000),sorted=vals.map(Math.abs).sort((a,b)=>a-b)
  const worst=rows[vals.findIndex(v=>Math.abs(v)===sorted.at(-1))]
  return {n:rows.length,min:Math.min(...vals),max:Math.max(...vals),
    meanAbs:sorted.reduce((a,b)=>a+b)/rows.length,p95Abs:sorted[Math.ceil(.95*rows.length)-1],
    above10:vals.filter(n=>n>10).length,belowMinus10:vals.filter(n=>n< -10).length,
    worst:[worst.tick,worst.side,worst.pad]}
}
for(const name of ['original','moved']){
  const file=join(src,name+'.take.json')
  const bytes=await readFile(file)
  const take=JSON.parse(bytes)
  assert.equal(take.metadata.sceneBase,original.revision)
  const {floor,tracks}=take.systems.actors
  const actor=take.frames[0].actors[0].id
  const rig=tracks[actor].rig
  const rows=[],skipped={},timeline=createTake(take)
  let bothAir=0,planned=0,confirmed=0,swing=0
  try{
    for(let tick=0;tick<timeline.length;tick++){
      const f=timeline.at(tick)
      const j=f.actors.find(a=>a.id===actor).joints
      const contacts=f.channels.actors.find(a=>a.id===actor).contacts
      let lifted=0
      for(const side of ['Left','Right']){
        const foot=contacts.find(c=>c.kind==='foot'&&c.side===side)
        const held=foot?.weight===1
        if(held)planned++
        if(held&&foot.touching)confirmed++
        const points=[['heel','Foot'],['toe','Toes']].map(([pad,key])=>{
          const center=j[side+key],radius=rig[pad]
          const sole=center&&[center[0],center[1]-radius,center[2]]
          return {center,radius,pad,sole,flatGap:sole?sole[1]-floor:null}
        })
        const airborne=!held&&points.every(p=>p.flatGap>.003)
        if(airborne){swing++;lifted++}
        for(const p of points){
          const hit=sample(p.sole)
          const phase=held&&foot.touching?(Math.abs(p.flatGap)<.003?'support':'raised-pad'):
            held?'unconfirmed':airborne?'swing':'transition'
          const row={tick,side,...p,phase,planned:held,touching:!!foot?.touching}
          if(!hit.valid||hit.body!==terrain.id){
            const reason=hit.reason??'other-floor'
            skipped[reason]=(skipped[reason]??0)+1
            rows.push({...row,valid:false,reason})
            continue
          }
          const {point,normal,body,geometry,surface,primitive,face,material,gapY}=hit
          rows.push({...row,valid:true,body,geometry,surface,primitive,face,material,point,normal,
            bedDelta:floor-point[1],gapY,normalGap:(p.center[1]-point[1])*normal[1]-p.radius})
        }
      }
      if(lifted===2)bothAir++
    }
  }finally{timeline.dispose()}
  const valid=rows.filter(r=>r.valid),active=valid.filter(r=>r.phase==='support')
  const group=phase=>statistics(valid.filter(r=>r.phase===phase),'gapY')
  const result={sourceSHA256:sha(bytes),floor,rig,actor,frames:take.frames.length,requested:rows.length,skipped,
    plannedFootFrames:planned,confirmedFootFrames:confirmed,swingFootFrames:swing,bothAir,
    bed:statistics(valid,'bedDelta'),support:group('support'),supportNormal:statistics(active,'normalGap'),
    flatSupport:statistics(active,'flatGap'),heel:statistics(active.filter(r=>r.pad==='heel'),'gapY'),
    toe:statistics(active.filter(r=>r.pad==='toe'),'gapY'),raisedPad:group('raised-pad'),
    swing:group('swing'),transition:group('transition'),unconfirmed:group('unconfirmed')}
  assert.equal(rows.length,4*take.frames.length)
  assert.equal(valid.length+Object.values(skipped).reduce((a,b)=>a+b,0),rows.length)
  assert.ok(valid.every(r=>Math.abs(Math.hypot(...r.normal)-1)<1e-7&&Math.abs(r.gapY-r.flatGap-r.bedDelta)<1e-9))
  assert.equal(sha(await readFile(file)),result.sourceSHA256)
  report.variants[name]=result
  await save(name,{coordinates:original.coordinates,units:'m',fps:take.fps,revision:original.revision,rows})
  console.log(name,JSON.stringify(result))
}
assert.equal(sha(await readFile(path)),digest)
await save('report',report)
