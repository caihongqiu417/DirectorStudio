// Read the public timeline. Recompute the support geometry without consulting
// the release solver's internal mass-center or contact-distance functions.
import {createTake} from '../../index.mjs'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {Vector3,Quaternion,Matrix4} from 'three'
import assert from 'node:assert/strict'

const start=performance.now(),cpu=process.cpuUsage()
const core=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core')
const output=join(core,'director-clip')
const source=join(core,'ensemble')
const hash=b=>createHash('sha256').update(b).digest('hex')
const v=p=>new Vector3(...p)
const q=b=>new Quaternion(...(b.rotation??[0,0,0,1])).normalize()
const shapes=b=>b.shapes??[b.shape]
const transform=b=>new Matrix4().compose(v(b.position),q(b),v(b.scale??[1,1,1]))
const mm=x=>x*1000
const bodyOf=(frame,id)=>frame.bodies.find(b=>b.id===id)

function bounds(spec,body){
  // Collider sizes, rotations and offsets are body-local and already scaled.
  const root=transform({position:body.position,rotation:body.rotation})
  const support=new Vector3(),min=new Vector3(Infinity,Infinity,Infinity),max=min.clone().negate()
  const com=new Vector3()
  let total=0
  for(const s of shapes(spec)){
    const center=v(s.offset??[0,0,0]).applyMatrix4(root)
    const weight=s.weight??1
    total+=weight
    com.addScaledVector(center,weight)
    assert.equal(s.type??s.kind,'box')
    const half=s.halfExtents?v(s.halfExtents):v(s.size).multiplyScalar(.5)
    const rotation=q(body).multiply(q(s))
    for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1]){
      const corner=new Vector3(x,y,z).multiply(half).applyQuaternion(rotation).add(center)
      if(corner.y<min.y)support.copy(corner)
      min.min(corner)
      max.max(corner)
    }
  }
  return {min,max,support,com:com.divideScalar(total)}
}

function triangles(mesh,pose,ground){
  const matrix=transform(pose)
  const point=new Vector3()
  let y=Infinity,lowest=null,count=0
  for(const [primitive,p] of mesh.primitives.entries()){
    assert.equal(p.indices.length%3,0)
    for(const [k,i] of p.indices.entries()){
      point.fromArray(p.positions,3*i).applyMatrix4(matrix)
      assert(Number.isFinite(point.y))
      assert(point.x>=ground.min.x&&point.x<=ground.max.x&&point.z>=ground.min.z&&point.z<=ground.max.z)
      if(point.y<y){
        y=point.y
        lowest={position:point.toArray(),primitive,triangle:Math.floor(k/3),vertex:i}
      }
      count++
    }
  }
  assert(count>0)
  return {lowest,triangles:count/3,meshGapMm:mm(y-ground.max.y)}
}

function difference(a,b,fps){
  const turn=q(b).multiply(q(a).invert()).normalize()
  const axis=new Vector3(turn.x,turn.y,turn.z)
  const angle=2*Math.atan2(axis.length(),Math.abs(turn.w))
  const spin=axis.normalize().multiplyScalar((turn.w<0?-1:1)*angle*fps)
  return {centerMps:v(b.com).sub(v(a.com)).multiplyScalar(fps).toArray(),
    worldRadps:spin.toArray()}
}

function measure(project,detached){
  const timeline=createTake(project)
  try{
    const {fps}=project
    const rigid=project.systems.rigid
    const spec=bodyOf(rigid,rigid.releaseBody)
    const floor=rigid.bodies.find(b=>b.ground)
    assert(floor&&['static','fixed'].includes(floor.mode))
    assert.equal(shapes(floor).length,1)
    const up=new Vector3(0,1,0).applyQuaternion(q(floor).multiply(q(shapes(floor)[0])))
    assert(Math.abs(up.y-1)<1e-7,'This check needs a horizontal floor')
    const ground=bounds(floor,floor)
    const id=spec.id
    const scene=project.systems.scene.scene
    const rows=[],events=[],frames=[]
    const playback=performance.now()
    for(let i=0;i<timeline.length;i++)frames.push(timeline.at(i))
    const playbackMs=performance.now()-playback
    const scan=performance.now()
    for(const frame of frames){
      const b=bodyOf(frame,id)
      const mesh=scene.meshes[b.geometry]
      const proxy=bounds(spec,b)
      assert(proxy.min.x>=ground.min.x&&proxy.max.x<=ground.max.x&&proxy.min.z>=ground.min.z&&proxy.max.z<=ground.max.z)
      const contact=frame.channels.rigid?.contacts?.find(c=>
        c.a===id&&c.b===floor.id||c.b===id&&c.a===floor.id)
      const proxyGapMm=mm(proxy.min.y-ground.max.y)
      const row={tick:frame.tick,position:b.position,rotation:b.rotation,com:proxy.com.toArray(),
        ...triangles(mesh,b,ground),proxyGapMm,proxyPenetrationMm:Math.max(0,-proxyGapMm),
        velocityMps:b.velocity??null,angularVelocityRadps:b.angularVelocity??null,
        contact:contact??null,substeps:frame.channels.rigid?.steps??null}
      if(rows.length)row.difference=difference(rows.at(-1),row,fps)
      events.push(...frame.events)
      rows.push(row)
    }
    const scanMs=performance.now()-scan
    const launch=events.find(e=>e.type==='scene.detached'&&e.body===id)
    const impact=events.find(e=>e.type==='scene.landed'&&e.body===id)
    const first=rows.find(r=>r.contact?.impulse>0)
    const findTick=type=>events.find(e=>e.type===type)?.tick??null
    const after=rows.filter(r=>r.tick>=(launch?.tick??0))
    const min=key=>after.reduce((a,b)=>b[key]<a[key]?b:a)
    const earliest=key=>after.find(r=>r[key]<=0)?.tick??null
    const corrected=after.filter(r=>r.meshGapMm<0)
    const rewind=[...new Set([launch?.tick,impact?.tick,0,timeline.length-1].filter(Number.isInteger))]
    for(const t of rewind)assert.deepEqual(timeline.at(t),frames[t])
    if(detached){
      assert(launch&&impact&&first)
      assert.equal(findTick('grasp.release'),launch.tick)
      assert.equal(findTick('grasp.transfer'),null)
      assert.equal(first.tick,impact.tick)
      assert(Math.abs(first.contact.impulse-impact.impulse)<1e-8)
      const at=rows[launch.tick]
      assert(v(at.difference.centerMps).distanceTo(v(launch.velocity))<1e-6)
      assert(v(at.difference.worldRadps).distanceTo(v(launch.angularVelocity))<1e-6)
    }else{
      assert(!launch&&!impact&&!first)
      assert.notEqual(findTick('grasp.transfer'),null)
      for(const row of rows){
        const pose=bodyOf(project.frames[row.tick],id)
        assert(v(row.position).distanceTo(v(pose.position))<1e-7)
        assert(q(row).angleTo(q(pose))<1e-6)
      }
    }
    const summary={id,massKg:spec.mass,floorTopY:ground.max.y,triangles:rows[0].triangles,
      frames:rows.length,fps,playbackMs,scanMs,rewind,
      transfer:findTick('grasp.transfer'),release:launch?.tick??null,miss:findTick('grasp.miss'),
      firstImpulse:impact?.tick??null,impulseNs:first?.contact.impulse??null,
      firstProxyAtOrBelow:earliest('proxyGapMm'),firstMeshAtOrBelow:earliest('meshGapMm'),
      firstMeshWithin1mm:after.find(r=>r.meshGapMm<=1)?.tick??null,
      minProxyMm:min('proxyGapMm').proxyGapMm,minProxyTick:min('proxyGapMm').tick,
      maxProxyPenetrationMm:Math.max(...after.map(r=>r.proxyPenetrationMm)),
      minMeshMm:min('meshGapMm').meshGapMm,minMeshTick:min('meshGapMm').tick,
      meshBelowFloor:corrected.map(r=>r.tick),last:rows.at(-1).tick}
    return {summary,rows,events}
  }finally{timeline.dispose()}
}

// Repeat free flight from the actual release boundary at one public rigid
// substep per frame. Validate every common sample before using subframe data.
function highRate(project,drop){
  const {releaseBody:id,...rigid}=structuredClone(project.systems.rigid)
  const prop=bodyOf(rigid,id),floor=rigid.bodies.find(b=>b.ground)
  const at=drop.summary.release
  const live=drop.rows[at]
  Object.assign(prop,{position:live.position,rotation:live.rotation,
    velocity:live.velocityMps,angularVelocity:live.angularVelocityRadps})
  const layout=project.systems.scene.scene
  const local=bodyOf(layout,id)
  const obj=layout.meshes[local.geometry],ground=bounds(floor,floor)
  const n=drop.rows[at+1].substeps
  const fps=project.fps*n
  const length=(drop.summary.last-at)*n
  const shot=createTake({format:'cine/take@1',fps,frames:Array.from({length},()=>({})),systems:{rigid}})
  const rows=[]
  let maxPositionError=0,maxAngleError=0
  try{
    for(let i=0;i<length;i++){
      const f=shot.at(i),b=bodyOf(f,id)
      assert.equal(f.channels.rigid.steps,1)
      const tick=at+Math.floor(i/n)+1
      const step=i%n+1
      const impulseNs=f.channels.rigid.contacts.filter(c=>[c.a,c.b].includes(id)&&[c.a,c.b].includes(floor.id))
        .reduce((sum,c)=>sum+c.impulse,0)
      const proxyGapMm=mm(bounds(prop,b).min.y-ground.max.y)
      rows.push({tick,step,time:(at*n+i+1)/fps,impulseNs,proxyGapMm,
        ...triangles(obj,{...b,scale:local.scale},ground)})
      if(step===n){
        maxPositionError=Math.max(maxPositionError,v(b.position).distanceTo(v(drop.rows[tick].position)))
        maxAngleError=Math.max(maxAngleError,q(b).angleTo(q(drop.rows[tick])))
      }
    }
  }finally{shot.dispose()}
  const first=rows.find(r=>r.impulseNs>0)
  const sum=rows.filter(r=>r.tick===drop.summary.firstImpulse).reduce((s,r)=>s+r.impulseNs,0)
  const firstFrame=rows.filter(r=>r.tick===drop.summary.firstImpulse)
  return {fps,maxPositionError,maxAngleError,
    matched:maxPositionError<1e-6&&maxAngleError<1e-6&&Math.abs(sum-drop.summary.impulseNs)<1e-6,
    first,firstFrameImpulseNs:sum,firstFrameMeshMinMm:Math.min(...firstFrame.map(r=>r.meshGapMm)),
    firstFrameProxyMinMm:Math.min(...firstFrame.map(r=>r.proxyGapMm)),
    firstMeshAtOrBelow:rows.find(r=>r.meshGapMm<=0)??null,
    firstProxyAtOrBelow:rows.find(r=>r.proxyGapMm<=0)??null,
    minProxyMm:Math.min(...rows.map(r=>r.proxyGapMm)),minMeshMm:Math.min(...rows.map(r=>r.meshGapMm)),rows}
}

async function check(i){
  const name=i+'.moved.take.json'
  const data=await readFile(join(source,name))
  const moved=JSON.parse(data)
  const baseline=await readFile(join(source,i+'.original.take.json'))
  const undo=await readFile(join(source,i+'.undo.take.json'))
  assert.equal(hash(undo),hash(baseline))
  const original=JSON.parse(baseline)
  const scene=moved.systems.scene.scene
  const cue=scene.interactions.find(c=>c.kind==='handoff'&&c.body===moved.systems.rigid.releaseBody)
  assert.equal(original.source.packSha256,moved.source.packSha256)
  const restored=structuredClone(moved)
  for(const [t,f] of restored.frames.entries()){
    const previous=original.frames[t].actors.find(a=>a.id===cue.receiver.actor)
    const receiver=f.actors.find(a=>a.id===cue.receiver.actor)
    receiver.hands=structuredClone(previous.hands)
  }
  // Only the two hand samples of the receiver change in the control.
  assert.deepEqual(restored,original)
  const drop=measure(moved,true),normal=measure(original,false)
  const repeated=measure(JSON.parse(undo),false)
  assert.deepEqual(normal.rows,repeated.rows)
  assert.deepEqual(normal.events,repeated.events)
  const substeps=highRate(moved,drop)
  console.log('Substep check',i,substeps.matched,substeps.maxPositionError,
    substeps.maxAngleError,substeps.firstFrameImpulseNs,substeps.firstFrameMeshMinMm)
  assert.equal(normal.summary.transfer,cue.tick)
  assert.equal(hash(data),hash(await readFile(join(source,name))))
  return {name,sha256:hash(data),originalSha256:hash(baseline),undoMatched:true,drop,normal,substeps}
}

const records=[]
for(const i of [0,1])records.push(await check(i))
const cost=process.cpuUsage(cpu)
const perf={node:process.version,elapsedMs:performance.now()-start,
  cpuMs:(cost.user+cost.system)/1000,maxRssMiB:process.resourceUsage().maxRSS/1024}
const dest=await mkdtemp(join(output,'landing-'))
await writeFile(join(dest,'report.json'),JSON.stringify({source,perf,records},null,2)+'\n',{flag:'wx'})
console.log(dest,perf)
for(const {name,drop,normal} of records){
  console.log(name,'restored',normal.summary.transfer,drop.summary)
  for(const i of [drop.summary.firstImpulse,drop.summary.last]){
    const row=drop.rows[i]
    console.log(i,'mesh',row.meshGapMm,'box',row.proxyGapMm,'mm')
  }
}
