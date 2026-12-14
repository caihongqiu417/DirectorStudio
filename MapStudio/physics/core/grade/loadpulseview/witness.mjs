// Read only. Sample the solver on either side of each real substep.
// The driven rigid limbs need not coincide with their animation targets.
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {createTake} from '../../../index.mjs'
import {build} from '../../../rigid/world.mjs'
import {proxyPose} from '../../../rigid/bodies.mjs'
import {blend,pose,xyz,sub,length} from '../../../rigid/math.mjs'
import {bedBackend} from '../bedmesh/index.mjs'
import {mannequin,block} from '../../project/terrain/geometry.mjs'
const R=createRequire(import.meta.url)('@dimforge/rapier3d-compat')
const [file,begin,end]=process.argv.slice(2)
const sha=x=>createHash('sha256').update(x).digest('hex')
const read=async suffix=>readFile(file.replace(/\.take\.json$/,suffix))
const original=await read('.take.json'),take=JSON.parse(original)
const proof=await read('.json'),stream=JSON.parse(proof)
const raw=await read('.steps.json'),steps=JSON.parse(raw)
const {rigid}=take.systems,{actor,crate}=take.metadata.port.extras
const {fps}=take,{hz}=rigid,per=hz/fps
assert(Number.isInteger(per)&&per>=1&&steps.length===take.frames.length*per)
assert.equal(stream.source,sha(original))
assert.equal(stream.id,actor)
assert.equal(stream.boxId,crate)
const all=rigid.proxies.filter(s=>s.actor===actor)
const legs=all.filter(s=>s.end&&/(Thigh|Shin)$/.test(s.joint))
assert(legs.length===4)
const samples=[]
let i=0
function backend(config){
  const specs=[...config.bodies,...config.proxies],handles=new Map(),last=new Map()
  class Observer extends R.World{
    createRigidBody(...params){
      const b=super.createRigidBody(...params)
      handles.set(specs[handles.size].id,b.handle)
      return b
    }
    step(...params){
      const src=steps[i++]
      const body=id=>this.getRigidBody(handles.get(id))
      const box=body(crate).collider(0)
      const active=src.time>=Number(begin)&&src.time<=Number(end)
      const before=active?legs.map(p=>xyz(body(p.id).linvel())):null
      super.step(...params)
      assert.deepEqual(pose(box),{position:src.box.position,rotation:src.box.rotation})
      const proxies={},contacts=[]
      for(const [k,p] of legs.entries()){
        const b=body(p.id)
        if(active){
          const start=proxyPose(p,{joints:stream.frames[Math.max(0,src.tick-1)].joints})
          const finish=proxyPose(p,{joints:stream.frames[src.tick].joints})
          const target=blend(start,finish,src.time+1-src.tick)
          const impulse=length(sub(before[k],last.get(p.id)))*b.mass()
          proxies[p.joint]={actual:pose(b),target,driveNs:impulse,maxNs:p.maxForce/hz}
        }
        last.set(p.id,xyz(b.linvel()))
      }
      if(active){
        const ids=new Map(all.map(p=>[body(p.id).handle,p.joint]))
        this.contactPairsWith(box,c=>{
          const joint=ids.get(c.parent().handle)
          if(!joint)return
          const b=c.parent()
          let shape=0
          while(shape<b.numColliders()&&b.collider(shape).handle!==c.handle)shape++
          assert(shape<b.numColliders())
          this.contactPair(box,c,(m,flip)=>{
            for(let j=0;j<m.numContacts();j++){
              const impulse=m.contactImpulse(j)
              if(!(impulse>0))continue
              const local=xyz(flip?m.localContactPoint2(j):m.localContactPoint1(j))
              contacts.push({joint,shape,impulse,local,solverGapMM:m.contactDist(j)*1000})
            }
          })
        })
        samples.push({time:src.time,tick:src.tick,box:pose(box),proxies,contacts})
      }
    }
  }
  const bed=bedBackend({...R,World:Observer},config)
  return build(bed.api,bed.config)
}
const tl=createTake(take,{rigid:backend})
const frames=[]
try{
  for(let tick=0;tick<tl.length;tick++){
    const f=tl.at(tick),joints=f.actors.find(a=>a.id===actor).joints
    assert.deepEqual(joints,stream.frames[tick].joints)
    frames.push({joints})
  }
}finally{tl.dispose()}
assert.equal(i,steps.length)
const feet=Object.fromEntries(all.filter(p=>p.joint.endsWith('Foot')&&p.shapes?.length>1).map(p=>[p.joint,p.shapes]))
const rig=mannequin(frames.map(f=>f.joints),fps,feet),box=block('Box',steps[0].box.size,[.5,.5,.5])
process.stdout.write(JSON.stringify({source:sha(original),proof:sha(proof),trajectory:sha(raw),hz,fps,
  actor:Buffer.from(rig.bytes).toString('base64'),box:Buffer.from(box).toString('base64'),
  actorAsset:sha(rig.bytes),frames,samples}))
