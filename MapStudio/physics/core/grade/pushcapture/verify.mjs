import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {readPack,dropKeys,sha} from '../../project/pack.mjs'
import {loadGuardPair} from './index.mjs'

// Read the exact output of terrain/prepare.mjs --guard. No second exporter,
// player process, model extraction or edit event is needed here.
const [home,build]=process.argv.slice(2)
const pair=await loadGuardPair(home)
const rows=JSON.parse(await readFile(join(build,'report.json'),'utf8'))
assert.equal(rows.length,2)
const result={proof:pair.proof,checks:[]}
let camera
for(const key of ['before','after']){
  const label='4-'+key
  const row=rows.find(r=>r.label===label)
  const {take,file,digest}=pair[key]
  assert.equal(row.file,file)
  assert.equal(row.digest,digest)
  assert.equal(row.shoes,pair.after.digest)
  async function verified(ext,hash){
    const data=await readFile(join(build,label+ext))
    assert.equal(await sha(data),hash,'导出摘要不符 '+label+ext)
    return data
  }
  const plan=JSON.parse(await verified('.plan.json',row.plan))
  const data=await verified('.surface.bin',row.surface)
  const {doc,parts}=await readPack(await verified('.directorpack',row.pack))
  const {actor,crate}=take.metadata.port.extras
  assert.equal(plan.source,digest)
  assert.equal(plan.actor,actor)
  for(const item of [doc,plan]){
    assert.equal(item.duration,take.frames.length)
    assert.equal(item.fps,take.fps)
  }
  camera??=doc.shots
  assert.deepEqual(doc.shots,camera)
  const cast=doc.actors.find(a=>a.id===actor)
  assert.equal(cast.path.length,plan.duration)
  for(const item of [cast,...doc.props]){
    const id=item.asset.split(':')[1]
    assert.ok(parts['Models/'+id+'.glb'],'缺少模型 '+item.id)
  }
  let count=0
  for(const [t,frame] of take.frames.entries()){
    const j=frame.actors.find(a=>a.id===actor).joints
    for(const bone of plan.names)for(const value of j[bone])assert.equal(plan.joints[count++],value)
    const step=cast.path[t]
    assert.equal(step.frame,t)
    assert.equal(step.position.x,-j.Pelvis[0])
    assert.equal(step.position.z,j.Pelvis[2])
  }
  assert.equal(count,plan.joints.length)
  assert.equal(doc.props.length,plan.tracks.length)
  for(const track of plan.tracks){
    const prop=doc.props.find(p=>p.id===track.id)
    const keys=dropKeys(track.frames.map((f,tick)=>({...f,tick})))
    assert.deepEqual(prop.motion,keys.length===1?[]:keys)
    for(const k of ['position','scale','rotation'])assert.deepEqual(prop[k],JSON.parse(JSON.stringify(keys[0][k])))
  }
  assert.equal(data.length,plan.panels.reduce((s,p)=>s+p.count*3*4*plan.duration,0))
  for(let n=0;n<data.length;n+=4)assert.ok(Number.isFinite(data.readFloatLE(n)),'表面缓存存在无效顶点')
  const box=plan.tracks.find(t=>t.id===crate).frames
  const travelMM=1000*Math.hypot(...[0,2].map(i=>box.at(-1).position[i]-box[0].position[i]))
  assert.equal(box.length,plan.duration)
  assert.ok(Math.abs(travelMM-pair.proof[key].travel)<.001,'箱移与工作台记录不一致')
  result.checks.push({...row,frames:plan.duration,fps:plan.fps,jointScalars:count,props:doc.props.length,
    surfaces:plan.panels.length,surfaceBytes:data.length,travelMM})
}
console.log(JSON.stringify(result,null,2))
