// Read-only check against the Director package and the real Studio set builder.
// Use a moved clip so grasp decides the first unheld frame, not a fixed tick.
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp,readdir} from 'node:fs/promises'
import {homedir} from 'node:os'
import {resolve,join,basename} from 'node:path'
import {createHash} from 'node:crypto'
import {unzipSync} from 'fflate'
import {Quaternion,Vector3} from 'three'
import {createTake} from '../../index.mjs'

const repo=resolve(import.meta.dirname,'../../../..')
const base=resolve(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/director-clip')
const checks=basename(process.argv[2]??'')
assert(checks.startsWith('check-'))
const source=join(base,checks)
const scenery=await readFile(join(repo,'Assets/Art/CoastalScenery.cs'),'utf8')
const boxCode=await readFile(join(repo,'Assets/Art/SetGeometry.cs'),'utf8')
const physicsCode=await readFile(join(repo,'Assets/Runtime/PropPhysics.cs'),'utf8')
assert(boxCode.includes('Vector3 h=size*.5f;'))
assert(physicsCode.includes('世界空间，米/秒及弧度/秒'))
const pair=scenery.match(/if\(set=="Studio"\)\s*\{[^{}]*?floor\.Box\(studio,V\(([^)]+)\),V\(([^)]+)\)\);/)
assert(pair,'Studio set changed, recheck bounds')
const triple=s=>s.split(',').map(n=>Number(n.replace(/f$/,'')))
const center=triple(pair[1]),size=triple(pair[2])
const topY=center[1]+size[1]/2
const report={checks,floor:{center,size,topY},observed:[]}

function estimate(a,b,fps){
  assert.equal(b.shapes.length,1)
  assert.equal(b.shape.type,'box')
  const pos=t=>new Vector3(...t.position)
  const q=t=>new Quaternion(...t.rotation).normalize()
  const com=t=>new Vector3(...t.shape.offset).applyQuaternion(q(t)).add(pos(t))
  const dq=q(b).multiply(q(a).invert()).normalize()
  const xyz=new Vector3(dq.x,dq.y,dq.z)
  const angle=2*Math.atan2(xyz.length(),Math.abs(dq.w))
  const angularVelocity=xyz.normalize().multiplyScalar((dq.w<0?-1:1)*fps*angle)
  return {origin:b.position,colliderCenter:com(b).toArray(),
    originMps:pos(b).sub(pos(a)).multiplyScalar(fps).toArray(),
    centerMps:com(b).sub(com(a)).multiplyScalar(fps).toArray(),
    worldRadps:angularVelocity.toArray()}
}

for(const name of (await readdir(source)).filter(n=>n.endsWith('-moved.take.json')).sort()){
  const take=JSON.parse(await readFile(join(source,name)))
  const scene=take.systems.scene.scene
  const bytes=await readFile(join(repo,'Tools/Verification/PropRecast',basename(take.source.file)))
  assert.equal(createHash('sha256').update(bytes).digest('hex'),take.source.packSha256)
  const data=unzipSync(bytes,{filter:r=>r.name==='project.director'})
  const doc=JSON.parse(new TextDecoder().decode(data['project.director']))
  assert.equal(scene.coordinates,'RH_Y_UP_METRES_XYZW')
  assert.equal(doc.stage.set,'Studio')
  assert.equal(doc.stageCues.length,0)
  assert.equal(take.fps,doc.fps)
  assert(!scene.bodies.some(b=>b.collision==='floor'))
  const shot=createTake(take)
  try{
    const frames=take.frames.map((_,i)=>shot.at(i))
    const release=frames.flatMap(f=>f.events).find(e=>e.type==='grasp.release')
    assert(release&&release.tick>0)
    const prop=doc.props.find(p=>p.id===release.bodyId)
    const model=scene.bodies.find(b=>b.id===prop.id)
    assert.equal(prop.physics.enabled,false)
    assert.equal(prop.physics.groundY,topY)
    assert.equal(model.mass,null)
    const body=t=>frames[t].bodies.find(b=>b.id===prop.id)
    const at=release.tick
    const speed=estimate(body(at-1),body(at),take.fps)
    const centerMeasured=new Vector3(...body(at).proxies[0].position)
    assert(centerMeasured.distanceTo(new Vector3(...speed.colliderCenter))<1e-7)
    assert(centerMeasured.y>topY)
    for(const j of [0,2])assert(Math.abs(speed.colliderCenter[j]-center[j])<size[j]/2)
    report.observed.push({name,file:take.source.file,coordinates:scene.coordinates,
      fps:take.fps,stage:doc.stage.set,inactiveTerrainBase:doc.stage.terrain.baseY,
      authoredFloorBody:false,proxy:model.proxies[0],mass:model.mass,inactiveSettings:prop.physics,
      release:at,estimatedFromTicks:[at-1,at],speed})
  }finally{shot.dispose()}
}
assert.equal(report.observed.length,2)
const folder=await mkdtemp(join(base,'ground-'))
await writeFile(join(folder,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
console.log(folder,report.floor)
for(const item of report.observed)console.log(item.name,item.release,item.speed)
