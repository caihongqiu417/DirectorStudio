// Export the actual offline workbench viewports before encoding anything.
// Run captioning and encoding separately to keep one CPU job active.
import assert from 'node:assert/strict'
import {readFile,writeFile,open,mkdtemp} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {createTake} from '../../../index.mjs'
import {bake,forViewport} from '../../studio/bake.mjs'
import {cameraFit,raster} from '../../screen/raster.mjs'
import {hash} from './measure.mjs'

const src=process.argv[2]
if(!src)throw Error('请指定已验证的镜头目录')
const out=await mkdtemp(join(dirname(src),'film-'))
console.log(out)
const load=async key=>JSON.parse(await readFile(join(src,key+'.json'),'utf8'))
const report=await load('report')
assert.equal(report.verified,true)
const width=770,height=500,shots=[]
const same=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,'缓存与测量不一致')
for(const name of ['original','moved']){
  const take=forViewport(await load('dock.'+name+'.take'))
  const trace=await load('dock.'+name+'.trace')
  const cache=bake(createTake(take),()=>{},take)
  const {mesh,geometry,bedId}=take.metadata.grade
  const meshes=take.systems.scene.scene.meshes
  const gate=take.systems.rigid.joints.find(j=>j.type==='hinge')
  const box=take.systems.environment.probes.find(p=>p.body)?.body
  assert.equal(meshes[geometry.excerpt].source,geometry.original)
  assert.equal(meshes[geometry.excerpt].primitives[0].indices.length,3*geometry.triangles)
  assert.equal(cache.fps,24)
  assert.equal(cache.frames.length,trace.length)
  const stats=cache.frames.map((f,i)=>{
    const row=trace[i],item=id=>f.bodies.find(b=>b.id===id)
    assert.equal(f.tick,i)
    assert.equal(row.tick,i)
    assert.ok(f.meshPoses.some(p=>p.id===bedId&&p.geometry===geometry.excerpt))
    const water=f.fields.find(s=>s.kind==='water')
    assert.equal(water.height.length,water.nx*water.nz)
    same(row.wave,water.peak)
    const cloth=f.cloth[0].vertices
    assert.equal(cloth.length,take.systems.cloth.items[0].vertices.length)
    cloth.at(-1).forEach((v,k)=>same(v,row.tip[k]))
    item(box).position.forEach((v,k)=>same(v,row.center[k]))
    const angle=row.angle*180/Math.PI
    assert.ok(f.details.some(t=>t.includes(angle.toFixed(1)+'°')))
    assert.equal(f.flags[3],row.cloth.length>0)
    return {tick:i,angle,board:item(gate.child),box:item(box),cloth:cloth.slice(-5),
      pivot:gate.pivot,pelvis:f.actors[0].joints.Pelvis,peakMM:1000*row.wave,
      tracks:[row.gateImpulse>1e-7,row.cloth.length>0,row.boxImpulse>1e-7]}
  })
  shots.push({name,cache,meshes,stats,digest:hash(take),geometry,systems:hash(take.systems)})
}
assert.equal(shots[0].systems,shots[1].systems)
assert.deepEqual(shots[0].geometry,shots[1].geometry)
const fit=cameraFit(shots.map(s=>s.cache)),n=shots[0].cache.frames.length
const draw=raster(fit,width,height,0)
const video=await open(join(out,'panels.rgba'),'wx')
try{
  for(let i=0;i<n;i++)for(const {cache,meshes} of shots){
    const pixels=draw(cache.frames[i],true,true,meshes)
    assert.equal(pixels.length,width*height*4)
    await video.writeFile(Buffer.from(pixels))
  }
}finally{await video.close()}
const log={src,width,height,fit,n,fps:24,shots:shots.map(({name,digest,geometry,stats,cache})=>({
  name,digest,geometry,stats,diagnostics:cache.diagnostics}))}
await writeFile(join(out,'camera.json'),JSON.stringify(log))
console.log('frames',n,'geometry',shots[0].geometry)
