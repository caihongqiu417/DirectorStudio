// Content fixture only. Scene/solver code has no project- or asset-specific branches.
import { createTimeline } from '../index.mjs'
import { createSession } from '../take.mjs'
import { loadScene, sampleScene, rigidInputs, makeLayer, surfaceQuery, worldPoint, createSystem as sample } from '../../scene/index.mjs'
import { createSystem as rigid } from '../../rigid/index.mjs'
import { createSystem as environment } from '../../environment/index.mjs'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import assert from 'node:assert/strict'

const review = resolve(process.env.ZAOJING_REVIEW ?? join(homedir(),'Documents/ZaojingReview'))
const project = join(review,'dock-shift01/dressed.zaojing')
const exchangePath = join(review,'engines/dock-v2/exchange')
const out = join(review,'CinePhysics-1213/core/map-example')
await mkdir(out,{recursive:true})
const dest = await mkdtemp(join(out,'release-'))
const save = (name,data) => writeFile(join(dest,name+'.json'),JSON.stringify(data,null,2)+'\n')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const digest = value => sha(JSON.stringify(value))
const distance = (a,b) => Math.hypot(...a.map((x,i)=>x-b[i]))
const original = sha(await readFile(project))
const scene = await loadScene(project,{exchangePath})
const {fps} = scene
const base = sampleScene(scene)
const get = (f,id) => f.bodies.find(b=>b.id===id)
const defaults = {
  format:'cine/prop-release-test@1', scene:scene.revision,
  body:'prop_8e2505afb1b7431b', water:'@water', bed:'@terrain',
  position:[22,.47,0], gripStart:[22,.47,0], mass:9.8, radius:.055,
  gripLocal:[.17,.44,0], lift:.08, liftFrames:15, release:18, length:192,feedback:true
}
const edit = process.argv[2] ? JSON.parse(await readFile(process.argv[2],'utf8')) : defaults
assert.equal(edit.format,defaults.format)
assert.equal(edit.scene,scene.revision,'Shot belongs to a different scene')
const {body:id,water,bed,gripStart,position,mass,radius,gripLocal,lift,liftFrames,release,length} = edit
const source = get(base,id)
assert(source && !scene.bodies.find(b=>b.id===id).source.locked)
assert.equal(source.proxies.length,1)
assert.equal(source.proxies[0].kind,'box')
assert(source.anchors.length)
assert(release>0 && release<length && liftFrames>0)
const [x,,z] = gripStart
const ray = {point:[x,50,z],direction:[0,-1,0]}
const waterHit = surfaceQuery(scene,get(base,water),ray)
const bedHit = surfaceQuery(scene,get(base,bed),ray)
const y = waterHit.point[1], depth = y-bedHit.point[1]
assert(depth>0)
const layer = makeLayer(scene,[{id,mass}])
const hand = worldPoint({...source,position:gripStart},gripLocal)
hand[1]+=radius
const geometryKey = () => {
  const hash = createHash('sha256')
  for (const m of Object.values(scene.meshes)) for(const p of m.primitives)
    for(const a of [p.positions,p.indices]) hash.update(new Uint8Array(a.buffer,a.byteOffset,a.byteLength))
  return hash.digest('hex')
}
const geometry = geometryKey()
const input = digest(base)
const sceneInfo = {title:scene.title,project,exchangePath,revision:scene.revision,projectSHA256:original,
  geometrySHA256:geometry,instances:base.bodies.length,triangles:base.bodies.reduce((s,b)=>s+scene.meshes[b.geometry].triangles,0),
  sourceId:id,asset:scene.bodies.find(b=>b.id===id).name,mesh:source.geometry,waterHit,bedHit}
await save('source',sceneInfo)
await save('object',{scale:source.scale,primitives:scene.meshes[source.geometry].primitives.map(p=>({
  positions:Array.from(p.positions),indices:Array.from(p.indices),material:p.material
}))})
console.log('Output',dest)

function shot(start,feedback) {
  const live = {id,position:start,rotation:source.rotation}
  const seed = sampleScene(scene,0,layer,[live])
  const {bodies,skipped} = rigidInputs(seed)
  // Fixed fixture: one flat bed patch at the measured water-column depth.
  // The source terrain's triangle mesh stays unchanged and remains queryable.
  assert.deepEqual(get(seed,bed).position,[0,0,0])
  assert.deepEqual(get(seed,bed).rotation,[0,0,0,1])
  assert(skipped.some(s=>s.id===bed))
  bodies.push({id:bed,mode:'static',position:[0,0,0],
    shape:{type:'box',size:[4,.2,4],offset:[x,y-depth-.1,z]}})
  const body = bodies.find(b=>b.id===id)
  body.mode='dynamic'
  const {offset,size}=body.shapes[0]
  const probeRadius=Math.min(...size)/2
  const tank={id:water,kind:'water',bounds:[x-2,z-2,x+2,z+2],depth,y,cell:.08,drag:1.2}
  const field=environment({surfaces:[tank],probes:[{id:'probe',body:id,mass,radius:probeRadius,offset}]})
  const sceneTrack=sample({scene,layer,liveIds:[id]})
  const rigidWorld=rigid({hz:144,bodies,proxies:[{id:'palm',actor:'lead',joint:'RightHand',radius}]})
  const timeline=createTimeline({
    fps,length,interval:12,dynamicIds:[id],
    systems:{scene:sceneTrack,rigid:rigidWorld,environment:feedback?field:{...field,step(frame){
      const r=field.step(frame)
      r.channels.environment.impulses=[]
      return r
    }}},
    sample(tick) {
      // One deterministic hand path for both the successful and missed reach.
      const rise=lift*(1-Math.cos(Math.PI*Math.min(1,tick/liftFrames)))/2
      const events=tick===0?[{type:'rigid.grab',body:id,proxy:'palm'}]:
        tick===release?[{type:'rigid.release',body:id,proxy:'palm'}]:[]
      return {bodies:[live],events,actors:[{id:'lead',joints:{RightHand:[hand[0],hand[1]+rise,hand[2]]}}]}
    }
  })
  const rows=[],hashes=[],scrubs=[]
  let maxAnchor=0,maxProxy=0
  try {
    for(let tick=0;tick<length;tick++){
      const f=timeline.at(tick),b=get(f,id),e=f.channels.environment,r=f.channels.rigid
      assert.equal(f.channels.scene.revision,scene.revision)
      assert.equal(f.bodies.length,base.bodies.length)
      for (const current of f.bodies) {
        const before=get(base,current.id)
        assert.equal(current.geometry,before.geometry)
        assert.deepEqual(current.scale,before.scale)
        if(current.id!==id){
          // Fixed Rapier transforms are float32. Compare the orientations modulo sign.
          assert(distance(current.position,before.position)<1e-5)
          assert(Math.abs(1-Math.abs(current.rotation.reduce((s,q,i)=>s+q*before.rotation[i],0)))<1e-5)
        }
      }
      const witness=sampleScene(scene,tick,layer,[b])
      const roundtrip=get(witness,id)
      for(const [i,a] of b.anchors.entries()) maxAnchor=Math.max(maxAnchor,distance(a.position,roundtrip.anchors[i].position))
      const point=b.proxies[0].position
      maxProxy=Math.max(maxProxy,distance(point,roundtrip.proxies[0].position))
      const palm=r.proxies[0].position
      const meshGap=tick<=release+1?surfaceQuery(scene,b,{point:palm}).distance-radius:null
      const contact=e.contacts.find(c=>c.body===id)
      const grid=field.readFields()[0], profile=[]
      for(let j=0;j<grid.nz;j++) profile.push(grid.height[j*grid.nx+Math.floor(grid.nx/2)])
      rows.push({tick,position:b.position,rotation:b.rotation,velocity:b.velocity,center:point,profile,
        joint:f.actors[0].joints.RightHand,palm,meshGap,hold:r.holds[0]?.surfaceGap??null,events:f.events,
        wave:e.surfaces[0].peak,peakXZ:e.surfaces[0].peakXZ,
        buoyancy:contact?.buoyancy??0,impulse:e.impulses[0]?.impulse??null})
      hashes.push(digest(f))
    }
    for(const tick of [release-1,release,Math.floor(length*.6),1,length-1,0]) {
      const replay=digest(timeline.at(tick))
      assert.equal(replay,hashes[tick],'Timeline seek changed frame '+tick)
      scrubs.push(tick)
    }
  } finally { timeline.dispose() }
  assert(maxAnchor<1e-6 && maxProxy<1e-6)
  const event=t=>rows.find(row=>row.events.some(e=>e.type===t))?.tick??null
  const tail=rows.slice(-Math.round(fps))
  const average=fn=>tail.reduce((sum,row)=>sum+fn(row),0)/tail.length
  return {rows,summary:{hash:digest(hashes),scrubs,skipped,maxAnchor,maxProxy,probeRadius,
    initialGap:rows[0].meshGap,grab:event('rigid.grabbed'),miss:event('rigid.missed'),release:event('rigid.released'),
    enter:event('environment.water.enter'),wave:Math.max(...rows.map(r=>r.wave)),endMeanY:average(r=>r.center[1]),
    endMeanBuoyancy:average(r=>r.buoyancy),weight:mass*9.81,finalY:rows.at(-1).center[1]}}
}

const outcomes={}
async function render(key,candidate){
  const shotResult=shot(candidate.position,candidate.feedback)
  await save(key+'.shot',candidate)
  await save(key+'.frames',shotResult.rows)
  outcomes[key]=shotResult.summary
  console.log(key,shotResult.summary)
}
const session=createSession(edit)
if(process.argv[2]) await render('custom',session.project)
else {
  await render('original',session.project)
  const test=session.propose({...edit,feedback:false})
  await render('noFeedback',test.project)
  session.discard(test.id)
  const moved=session.propose({...edit,position:[position[0],position[1],position[2]-1.2]})
  await render('moved',moved.project)
  assert.deepEqual(session.project,edit)
  session.approve(moved.id)
  assert.deepEqual(session.project,moved.project)
  const undo=session.undo()
  await render('undo',undo.project)
  session.approve(undo.id)
  assert.deepEqual(session.project,edit)
}
assert.equal(geometry,geometryKey())
assert.equal(input,digest(sampleScene(scene)))
assert.equal(original,sha(await readFile(project)))
await save('report',{sceneInfo,fps,length,outcomes,revision:session.revision})
if(!process.argv[2]){
  const {original:a,moved:b,noFeedback:c,undo:d}=outcomes
  assert.equal(a.hash,d.hash)
  assert.notEqual(a.hash,b.hash)
  assert.equal(a.grab,0)
  assert.equal(a.release,release)
  assert(a.enter>release && a.wave>0)
  assert.equal(b.miss,0)
  assert.equal(b.grab,null)
  assert(b.enter<a.enter)
  assert(Math.abs(a.endMeanBuoyancy-a.weight)<1)
  assert(Math.abs(c.finalY-(bedHit.point[1]+c.probeRadius))<.002)
}
