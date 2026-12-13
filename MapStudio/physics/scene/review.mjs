// Run from repository root. All output is a fresh subdirectory of MAP_DIST.
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {loadScene,makeLayer,createSystem,rigidInputs,worldPoint,sampleScene,surfaceQuery,
  firstSurface,suggestAnchor,hostPose,unityLayout,bindHost,replay,sceneJSON} from './index.mjs'
import {previewHTML} from './preview.mjs'
import {digest} from './load.mjs'

const root=process.env.MAP_DIST
assert.ok(root && /^[cC]:[\\/]/.test(root),'Set MAP_DIST on C:')
const out=await mkdtemp(join(root,'review-'))
const read=async path=>(await readFile(path,'utf8')).replace(/^\uFEFF/,'')
const save=(name,data)=>writeFile(join(out,name),typeof data==='string'?data:JSON.stringify(data,null,2),{flag:'wx'})
const compare=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const triangles=s=>s.bodies.reduce((n,b)=>n+(s.meshes[b.geometry]?.triangles??0),0)
const summary={takes:[],maps:[]}
const source='Evidence/PropRecastVerified'
const motion=await read(join(source,'现场读数.json'))
const priorSkin=JSON.parse(await read(join(source,'四手与道具三角面.json')))
for (const take of JSON.parse(motion).takes) {
  const project=join('Tools/Verification/PropRecast',take.name+'·双人交接.directorpack')
  const before=digest(await readFile(project))
  const scene=await loadScene(project)
  const raw=await loadScene(join(source,take.name+'.director'))
  const b=scene.bodies.find(p=>p.id===take.id)
  assert.equal(b.source.asset,take.asset)
  assert.deepEqual(b.anchors,raw.bodies.find(p=>p.id===take.id).anchors)
  assert.equal(scene.duration,take.samples.length)
  const cue=scene.interactions.find(c=>c.kind==='handoff' && c.body===take.id)
  assert.equal(cue.tick,take.transferFrame)
  const liveAt=tick=>{
    const p=take.samples[tick]
    assert.equal(tick,p.frame)
    return [{id:take.id,...hostPose('director',{position:p.position,rotation:p.orientation,scale:b.scale})}]
  }
  const base=makeLayer(scene), samples=[...replay(scene,{liveAt,host:'unreal'})], header=samples.shift()
  const frame=samples[cue.tick], body=frame.bodies.find(v=>v.id===b.id)
  const a=body.anchors.find(v=>v.id===cue.giver.anchor)
  const lookup=scene.meshes[b.geometry]
  const extent=lookup.max.map((x,i)=>x-lookup.min[i])
  assert.ok(compare(extent,[take.extent.x,take.extent.y,take.extent.z])<1e-5)
  const query={point:worldPoint(body,a.local.map((x,i)=>x+(i===1?.008:0)))}
  const proposed=suggestAnchor(scene,body,a.id,query)
  const layer=makeLayer(scene,[{id:b.id,anchors:[{...proposed.anchor,kind:a.kind}]}])
  const undo=makeLayer(scene,[])
  const altered=sampleScene(scene,cue.tick,layer,liveAt(cue.tick))
  const newA=altered.bodies.find(x=>x.id===b.id).anchors.find(x=>x.id===a.id)
  const moved=compare(a.position,newA.position)
  assert.ok(moved>.001)
  const after=surfaceQuery(scene,body,{point:newA.position})
  assert.ok(after.distance<1e-6)
  const measurements=[]
  for (const role of ['giver','receiver']) {
    const target=body.anchors.find(a=>a.id===cue[role].anchor)
    const actual=surfaceQuery(scene,body,{point:target.position})
    const stale=surfaceQuery(scene,body,{point:worldPoint(body,cue[role].rawLocal)})
    assert.ok(actual.distance<1e-6)
    measurements.push({role,anchor:target.id,meshGapMm:actual.distance*1000,rawGapMm:stale.distance*1000,actual})
  }
  const live=createSystem({scene,liveIds:[b.id]})
  let maxGap=0
  for (const f of samples) {
    const args={tick:f.tick,bodies:liveAt(f.tick)}
    const snap=live.snapshot(), value=live.step(args)
    live.restore(snap)
    assert.deepEqual(live.step(args),value)
    assert.deepEqual(value.bodies,f.bodies)
    assert.deepEqual(sampleScene(scene,f.tick,undo,args.bodies).bodies,f.bodies)
    const object=f.bodies.find(v=>v.id===b.id)
    for (const a of object.anchors)
      maxGap=Math.max(maxGap,surfaceQuery(scene,object,{point:a.position}).distance)
  }
  assert.ok(maxGap<1e-6)
  const prefix='take'+(summary.takes.length+1)
  const html=await previewHTML(scene,b.id,samples,layer)
  await save(prefix+'.html',html)
  await save(prefix+'.scene.json',sceneJSON(scene))
  await save(prefix+'.original.json',base)
  await save(prefix+'.edited.json',layer)
  await save(prefix+'.undo.json',undo)
  await save(prefix+'.ndjson',[header,...samples].map(o=>JSON.stringify(o)).join('\n')+'\n')
  await save(prefix+'.edited.ndjson',[...replay(scene,{liveAt,layer,host:'unity'})].map(o=>JSON.stringify(o)).join('\n')+'\n')
  await save(prefix+'.undo.ndjson',[...replay(scene,{liveAt,layer:undo,host:'unreal'})].map(o=>JSON.stringify(o)).join('\n')+'\n')
  assert.equal(digest(await readFile(project)),before)
  assert.deepEqual(JSON.parse(sceneJSON(scene)).meshes[b.geometry].min,lookup.min)
  const skin=priorSkin[take.name]
  summary.takes.push({prefix,project,sha256:before,source:scene.source,track:digest(motion),duration:scene.duration,fps:scene.fps,
    tick:cue.tick,triangles:triangles(scene),extent,measurements,maxGapMm:maxGap*1000,
    edited:{movedMm:moved*1000,meshGapMm:after.distance*1000,witness:after},warnings:scene.warnings,
    archivedSkin:{file:source+'/四手与道具三角面.json',order:skin.order,originalOnly:skin.frames?.find(f=>f.frame===cue.tick)}})
}
await save('takes.json',summary.takes)
console.log(out)
const catalog={
  Table:{bounds:{min:[-.73,0,-.369],max:[.73,.78,.369]},
    anchors:[{id:'Tabletop',kind:'contact',local:[0,.78,-.30],normal:[0,1,0],origin:'Assets/Art/PropSockets.cs'}]},
  Crate:{bounds:{min:[-.44,-.01,-.39],max:[.44,.71,.39]},
    anchors:[{id:'Tabletop',kind:'contact',local:[0,.70,-.15],normal:[0,1,0],origin:'Assets/Art/PropSockets.cs'}]}
}
const physics=await loadScene('Assets/StreamingAssets/Examples/PropPhysics.director',{catalog})
const frames=[...replay(physics,{host:'unity'})]
assert.equal(frames.length,241)
assert.equal(frames[21].events[0].tick,20)
assert.equal(frames[21].bodies.find(b=>b.id==='drop').poseSource,'bake')
assert.equal(frames[21].bodies.find(b=>b.id==='ball').proxies[0].kind,'sphere')
assert.equal(rigidInputs(frames[21]).bodies.length,4)
await save('bake.ndjson',frames.map(f=>JSON.stringify(f)).join('\n')+'\n')
await save('catalog.json',catalog)
summary.bake={fps:physics.fps,duration:physics.duration,hits:physics.events,geometry:'catalog proxies only'}
const engines=process.argv[2]
if (engines) for (const name of ['dock-v2','hall-v2']) {
  const project=join(engines,'..',name==='dock-v2'?'dock-shift01/dressed.zaojing':'hall-walk-v2/restored.zaojing')
  const layoutScene=await loadScene(project)
  const map=await loadScene(project,{exchangePath:join(engines,name,'exchange')})
  assert.equal(layoutScene.bodies.flatMap(b=>b.proxies).length,map.bodies.flatMap(b=>b.proxies).length)
  await save(name+'.layout.json',sceneJSON(layoutScene))
  const packed=await loadScene(join(engines,name,'Stage.directorpack'))
  const frame=sampleScene(map), other=sampleScene(packed)
  const obstacles=frame.bodies.flatMap(b=>b.proxies)
  const exported=other.bodies.flatMap(b=>b.proxies)
  assert.equal(triangles(map),triangles(packed))
  assert.equal(obstacles.length,exported.length)
  assert.deepEqual(map.markers,packed.markers)
  for(const p of obstacles){
    const same=exported.find(q=>q.id===p.id)
    assert.ok(compare(p.position,same.position)<1e-5 && compare(p.size,same.size)<1e-5)
    assert.ok(compare(p.rotation,same.rotation)<1e-5)
  }
  const metrics={name,source:map.source,project,authored:layoutScene.bodies.length,
    supports:layoutScene.bodies.flatMap(b=>b.anchors).length,bodies:map.bodies.length,packBodies:packed.bodies.length,
    obstacles:obstacles.length,markers:map.markers.length,triangles:triangles(map),warnings:[...map.warnings,...packed.warnings]}
  summary.maps.push(metrics)
  await save(name+'.sample.json',frame)
  await save(name+'.rigid.json',rigidInputs(frame))
  if (name!=='dock-v2') continue
  const folder=join(engines,'hall-hosts'), results=join(folder,'after')
  const layout=join(folder,'UNITY/Assets/Zaojing_9021c01e9f2a/Layout.unity')
  const unity=bindHost(map,unityLayout(await read(layout)))
  const maxPos=Math.max(...unity.bodies.map((b,i)=>compare(b.position,map.bodies[i].position)))
  assert.ok(maxPos<1e-4)
  metrics.unity={layout,records:unity.bodies.length+unity.markers.length,maxPos,hostSHA256:unity.source.hostSHA256}
  const profile=JSON.parse(await read(join(results,'profile.json')))
  assert.equal(profile.worldId,map.worldId)
  for (const host of ['unity','ue']) {
    const input=await read(join(results,'profile.'+host+'.csv'))
    const scene=host==='unity'?unity:map, sample=sampleScene(scene)
    const rows=input.trim().split(/\r?\n/).slice(1).map(row=>{
      const [i,x,z,y,recorded]=row.split(',').slice(0,5).map(Number), point=[host==='unity'?-x:x,y+profile.step,z]
      const hit=firstSurface(scene,sample,{point,direction:[0,-1,0],maxDistance:2*profile.step})
      assert.ok(hit,'No surface '+i)
      return {i,point,hit,recorded,error:Math.abs(hit.point[1]-recorded)}
    })
    const maxError=Math.max(...rows.map(r=>r.error))
    assert.equal(rows.length,profile.points.length)
    assert.ok(maxError<1e-4)
    metrics[host+'Profile']={samples:rows.length,maxError,sha256:digest(input)}
    await save(host+'-profile.json',rows)
  }
}
await save('results.json',summary)
console.log(summary.maps,summary.takes.map(t=>[t.project,t.maxGapMm,t.edited.movedMm,t.warnings]))
