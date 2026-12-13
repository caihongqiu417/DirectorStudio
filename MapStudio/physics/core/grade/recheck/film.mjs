// Render both confirmed files through the workbench CPU viewport, in lockstep.
import assert from 'node:assert/strict'
import {readFile,mkdtemp,open,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {forViewport,bake} from '../../studio/bake.mjs'
import {cameraFit,raster} from '../../screen/raster.mjs'
import {distance,horizontal,sphereBoxGap} from './index.mjs'
import {hash} from './replay.mjs'

const dir=process.argv[2]
if(!dir)throw Error('请指定已通过回放核对的走位复查目录')
const load=async key=>JSON.parse(await readFile(join(dir,key+'.json'),'utf8'))
const {verified,decision,versions}=await load('report')
const candidate=process.argv[3]??decision.suggestion
assert.ok(verified&&candidate&&decision.reviewed.some(c=>c.name===candidate),'缺少经核对的候选路线')
const out=await mkdtemp(join(dir,'review-'))
console.log(out)
const width=770,height=436,view=0,shots=[]
for(const name of ['reference',candidate]){
  const input=await load(name+'.take')
  const trace=await load(name+'.trace')
  const stats=versions[name]
  assert.equal(hash(trace.map(r=>r.digest)),stats.digest)
  const take=forViewport(input),solver=createTake(take)
  const cache=bake({length:solver.length,fps:solver.fps,dispose:solver.dispose,at(i){
    const frame=solver.at(i)
    assert.equal(hash(frame),trace[i].digest,'重新打开后物理状态不同 '+i)
    return frame
  }},()=>{},take)
  assert.equal(cache.fps,24)
  const boxId=take.systems.environment.probes.find(p=>p.body).body
  const {id,geometry,bedId}=take.metadata.grade
  const meshes=take.systems.scene.scene.meshes
  assert.equal(meshes[geometry.excerpt].source,geometry.original)
  const rig=take.systems.actors.tracks[id].rig
  const rows=cache.frames.map((f,i)=>{
    const row=trace[i],box=f.bodies.find(b=>b.id===boxId)
    const water=f.fields.find(g=>g.kind==='water')
    assert.ok(f.meshPoses.some(p=>p.id===bedId&&p.geometry===geometry.excerpt))
    assert.equal(f.tick,i)
    assert.equal(water.height.length,water.nx*water.nz)
    assert.ok(distance(row.boxCenter,box.position)<1e-6)
    assert.ok(distance(row.tip,f.cloth[0].vertices.at(-1))<1e-6)
    const joints=f.actors.find(a=>a.id===id).joints
    for(const [side,foot] of Object.entries(row.feet))for(const pad of ['heel','toe']){
      assert.ok(distance(joints[side+(pad==='toe'?'Toes':'Foot')],foot[pad].point)<1e-7)
      const gap=sphereBoxGap(foot[pad].point,rig[pad],{...box,size:box.shape.size})
      assert.ok(Math.abs(gap*1000-foot[pad].boxMM)<.001)
    }
    return {...row,size:box.shape.size,boxCM:horizontal(row.boxCenter,trace[0].boxCenter)*100}
  })
  const info={name,rows,geometry,rig,digest:stats.digest,source:hash(input),
    xCM:(stats.xFromSource??0)*100,zCM:stats.zFromSource*100,
    diagnostics:cache.diagnostics}
  shots.push({cache,meshes,info,boxId,systems:hash(take.systems)})
}
assert.equal(shots[0].systems,shots[1].systems)
const fit=cameraFit(shots.map(s=>s.cache)),count=shots[0].cache.frames.length
const draw=raster(fit,width,height,view)
// Opposite leg inset. Track the midpoint of both walks using one common camera.
const inset={width:326,height:136,view:1,span:[.67,.27,.46],centers:[]}
const file=await open(join(out,'pair.rgba'),'wx')
try{
  for(let i=0;i<count;i++){
    const points=shots.flatMap(s=>Object.values(s.info.rows[i].feet).map(f=>f.heel.point))
    const center=[0,1,2].map(k=>points.reduce((a,p)=>a+p[k],0)/points.length)
    center[1]+=.09
    inset.centers.push(center)
    const reverse=raster({...fit,center,span:inset.span},inset.width,inset.height,inset.view)
    for(const s of shots){
      const f=s.cache.frames[i]
      const pixels=draw(f,true,true,s.meshes)
      assert.equal(pixels.length,width*height*4)
      await file.writeFile(Buffer.from(pixels))
      const legs=reverse({actors:f.actors,bodies:f.bodies.filter(b=>b.id===s.boxId)},false,false)
      await file.writeFile(Buffer.from(legs))
    }
  }
}finally{await file.close()}
const focus=[...new Set(shots.flatMap(({info:{name}})=>[versions[name].worst.tick,versions[name].deepestToe.tick]))]
  .sort((a,b)=>a-b)
const data={width,height,view,fit,inset,count,fps:24,focus,shots:shots.map(s=>s.info)}
await writeFile(join(out,'camera.json'),JSON.stringify(data))
const key=focus.map(i=>({tick:i,frames:shots.map(({info})=>({name:info.name,feet:info.rows[i].feet,boxCM:info.rows[i].boxCM}))}))
await writeFile(join(out,'focus.json'),JSON.stringify(key,null,2))
console.log('frames',count,'checks',focus)
