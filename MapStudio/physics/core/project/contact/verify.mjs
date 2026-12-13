// Independent player readback against the saved frames. The signed distance
// below measures animation-driven spheres vs a box, never skin penetration.
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {Quaternion,Vector3} from 'three'
import assert from 'node:assert/strict'
import {sha,readPack} from '../pack.mjs'

const [source,output,readback]=process.argv.slice(2)
const read=async (dir,path)=>JSON.parse(await readFile(join(dir,path+'.json'),'utf8'))
const report=await read(output,'report')
const measured=await read(readback,'report')
const result=[]
const distance=(p,q)=>Math.hypot(...p.map((x,i)=>x-q[i]))
for(const [n,row] of report.entries()){
  const name=row.i+'-'+row.label
  const take=await read(output,name+'.take')
  const expected=await read(output,name+'.frames')
  const actual=await read(readback,n+'.unity')
  const original=await read(source,row.i+'.unity')
  assert.equal(measured[n].sha,row.copy)
  assert.equal(await sha(await readFile(join(output,name+'.directorpack'))),row.copy)
  const {doc}=await readPack(await readFile(join(output,name+'.directorpack')))
  const base=await readPack(await readFile(join(source,row.i+'.directorpack')))
  assert.equal(base.signature,take.native.signature)
  const id=take.native.active.outputId??take.native.id
  assert.equal(doc.props.pop().id,id)
  assert.deepEqual(doc,base.doc)
  assert.deepEqual(actual.actors,original.actors)
  assert.deepEqual(actual.props.filter(p=>p.id!==id),original.props)
  const prop=actual.props.find(p=>p.id===id)
  const spec=take.native.spec
  const stats={name,frames:actual.duration,actorAndFloorExact:true,maxPositionMM:0,maxAngleDeg:0,maxScale:0,overlapMM:0}
  for(const [i,f] of expected.entries()){
    const p=prop.positions[i],r=prop.rotations[i],s=prop.scales[i]
    const origin=[-p.x,p.y,p.z]
    const q=new Quaternion(r.x,-r.y,-r.z,r.w).normalize()
    stats.maxPositionMM=Math.max(stats.maxPositionMM,1000*distance(origin,f.position))
    stats.maxAngleDeg=Math.max(stats.maxAngleDeg,180/Math.PI*q.angleTo(new Quaternion(...f.rotation).normalize()))
    stats.maxScale=Math.max(stats.maxScale,distance([s.x,s.y,s.z],f.scale))
    for(const bone of take.systems.rigid.proxies){
      const point=take.frames[i].actors.find(a=>a.id===bone.actor).joints[bone.joint]
      const loc=new Vector3(...point).sub(new Vector3(...origin)).applyQuaternion(q.clone().invert()).toArray()
      const face=loc.map((x,k)=>Math.abs(x-spec.center[k])-spec.size[k]/2)
      const gap=Math.hypot(...face.map(x=>Math.max(x,0)))+Math.min(0,Math.max(...face))-bone.radius
      if(-gap*1000>stats.overlapMM)Object.assign(stats,{overlapMM:-gap*1000,tick:i,joint:bone.joint})
    }
  }
  console.log(stats)
  assert(stats.maxPositionMM<.001&&stats.maxAngleDeg<.001&&stats.maxScale<1e-5)
  if(!row.hits.length)assert.equal(stats.overlapMM,0)
  result.push(stats)
}
await writeFile(join(readback,'verify.json'),JSON.stringify(result,null,2),{flag:'wx'})
