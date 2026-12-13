import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {scene} from '../../../index.mjs'
import {reblock} from '../../placement/index.mjs'
import {createIndexedFloor} from '../cells.mjs'
import {livePreview} from './index.mjs'
import {hash} from './measure.mjs'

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
  console.log(name,JSON.stringify(results[name]))
}
await writeFile(join(out,'audit.json'),JSON.stringify(results))
