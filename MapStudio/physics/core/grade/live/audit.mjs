import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {scene} from '../../../index.mjs'
import {reblock} from '../../placement/index.mjs'
import {edited} from '../../studio/edit.mjs'
import {createIndexedFloor} from '../cells.mjs'
import {livePreview} from './index.mjs'
import {hash,measure} from './measure.mjs'

const out=process.argv[2]
if(!out)throw Error('请提供 run.mjs 的输出目录')
const review=process.env.ZAOJING_REVIEW??join(homedir(),'Documents/ZaojingReview')
const map=await scene.loadScene(join(review,'dock-shift01/dressed.zaojing'),
  {exchangePath:join(review,'engines/dock-v2/exchange')})
const load=async name=>JSON.parse(await readFile(join(out,name+'.json'),'utf8'))
const baseline=await load('dock.original-source.take'),report=await load('report')
const fromStart=reblock(baseline,{id:report.fit.id,offset:[0,0,.75]}).project
assert.equal(hash(fromStart),hash(await load('dock.moved-source.take')))
const sample=createIndexedFloor(map),results={}
function range(v){return [Math.min(...v),Math.max(...v)]}
for(const name of ['original','moved']){
  const t=await load('dock.'+name+'.take')
  const rows=await load('dock.'+name+'.trace')
  const motion=name==='original'?baseline:fromStart
  const p=livePreview(motion,report.fit.id,{sample,revision:map.revision,
    bedId:report.bedId,waterId:t.systems.environment.surfaces[0].id}).project
  assert.equal(hash(t.frames),hash(p.frames))
  assert.equal(hash(t.systems.rigid),hash(p.systems.rigid))
  assert.equal(hash(t.systems.environment),hash(p.systems.environment))
  assert.throws(()=>livePreview(t,report.fit.id,{}),/平底源/)
  const heels=rows.flatMap(row=>row.pads.filter(p=>p.kind==='heel').map(p=>({
    tick:row.tick,side:p.side,support:p.support,boxImpulseNs:row.boxImpulse,
    followMM:p.followError*1000,collisionMM:p.rigidGap*1000,actualHeightMM:p.proxyTerrainGap*1000})))
  const stance=heels.filter(p=>p.support)
  const worst=arr=>arr.reduce((a,b)=>a.followMM>b.followMM?a:b)
  const feet=t.frames.flatMap(f=>['Left','Right'].flatMap(s=>
    ['Foot','Toes'].map(k=>f.actors[0].joints[s+k])))
  results[name]={supportHeightRangeMM:range(stance.map(p=>p.actualHeightMM)),
    worstStance:worst(stance),worstAll:worst(heels),footBoundsXZ:[range(feet.map(p=>p[0])),range(feet.map(p=>p[2]))],
    missedWater:rows.filter(r=>!r.actorWet).length}
  // One-variable control for the largest off-stance error. The same actor,
  // colliders, water surface and slope remain active as the box moves aside.
  if(name==='moved'){
    const boxId=t.dynamicIds[0],shift=[-1.45,0,0]
    const variant=edited(t,{action:'move',id:boxId,value:shift})
    assert.equal(hash(variant.frames),hash(t.frames))
    const control=measure(variant,{sample,source:motion,bedId:report.bedId,boxId})
    const peak=worst(heels)
    const heel=control.rows[peak.tick].pads.find(p=>p.kind==='heel'&&p.side===peak.side)
    assert.equal(control.result.box.count,0)
    results[name].boxControl={boxId,shift,probe:peak,withoutContactMM:heel.followError*1000,
      peakFollowMM:control.result.mm.followError.max,hash:control.result.hash}
    await writeFile(join(out,'box-away.take.json'),JSON.stringify(variant))
  }
  console.log(name,JSON.stringify(results[name]))
}
await writeFile(join(out,'audit.json'),JSON.stringify(results))
