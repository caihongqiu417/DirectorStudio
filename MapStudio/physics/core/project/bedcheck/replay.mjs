// Fresh replay, with an independent observer for crate, bed and actor contacts.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {createTake} from '../../../index.mjs'
import {build} from '../../../rigid/world.mjs'
import {bedBackend} from '../../grade/bedmesh/index.mjs'
import {mannequin,block} from '../terrain/geometry.mjs'
import {Quaternion,Vector3} from 'three'
const R=createRequire(import.meta.url)('@dimforge/rapier3d-compat')
assert.equal(R.version(),'0.21.0')
const prefix=process.argv[2].replace(/\.take\.json$/,'')
const sha=b=>createHash('sha256').update(b).digest('hex')
const read=async suffix=>JSON.parse(await readFile(prefix+suffix))
const input=await readFile(prefix+'.take.json'),take=JSON.parse(input),source=sha(input)
const {grade,port}=take.metadata,{actor:id,crate:boxId}=port.extras,{bedId}=grade
const {rigid,scene}=take.systems
const actor=rigid.proxies.filter(p=>p.actor===id)
const floor=rigid.bodies.find(b=>b.id===bedId)
const mesh=floor.shapes.find(s=>s.type==='bedmesh')
const hz=rigid.hz,fps=take.fps,per=hz/fps
const proof=await read('.json')
assert.equal(proof.source,source)
assert.equal(proof.id,id)
assert.equal(proof.boxId,boxId)
assert.equal(proof.frames.length,take.frames.length)
assert.equal(proof.fps,fps)
assert(Number.isInteger(per)&&per>=1)
if(mesh){
  const b=scene.scene.bodies.find(b=>b.id===bedId)
  assert.deepEqual(b.scale,[1,1,1])
  assert.deepEqual(floor.position,b.position)
  assert.deepEqual(floor.rotation,b.rotation)
  const surface=scene.scene.meshes[b.geometry]
  assert.equal(surface.primitives.length,1)
  assert.deepEqual(mesh.positions,surface.primitives[0].positions)
  assert.deepEqual(mesh.indices,surface.primitives[0].indices)
}
const xyz=p=>[p.x,p.y,p.z]
const pose=c=>({position:xyz(c.translation()),rotation:[...xyz(c.rotation()),c.rotation().w]})
const support=[],hits=[],submitted=[],joints=[],controls={source,contact:[],free:[]}
const frames=[]
function render(ignore){
  let tick,steps
  function factory(config){
    const specs=[...config.bodies,...config.proxies],map=new Map(),handles=new Map(),colliders=new Map()
    class Witness extends R.World{
      createRigidBody(...args){
        const b=super.createRigidBody(...args),spec=specs[map.size]
        map.set(b.handle,spec)
        handles.set(spec.id,b.handle)
        return b
      }
      createCollider(desc,parent){
        const c=super.createCollider(desc,parent),part=map.get(parent.handle)
        assert.equal(c.collisionGroups()>>>0,0xffffffff)
        colliders.set(c.handle,parent.numColliders()-1)
        if(part.id===bedId&&mesh)assert.equal(c.shapeType(),R.ShapeType.TriMesh)
        if(part.id===boxId){
          c.setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS)
          c.setContactForceEventThreshold(0)
        }
        if(ignore&&part.id===boxId)c.setCollisionGroups(0x00010001)
        if(ignore&&part.actor===id)c.setCollisionGroups(0x00020002)
        return c
      }
      step(...args){
        const rb=key=>this.getRigidBody(handles.get(key))
        const box=rb(boxId).collider(0)
        assert.equal(rb(boxId).numColliders(),1)
        assert.equal(box.shapeType(),R.ShapeType.Cuboid)
        const before=pose(box)
        super.step(...args)
        const {position,rotation}=pose(box),size=xyz(box.halfExtents()).map(x=>2*x)
        const log=ignore?controls.free:controls.contact,time=(log.length+1)/per-1
        const all=[],floorHits=[],forces={},proxies={},impulses={},anchors=[],response=[]
        args[0].drainContactForceEvents(ev=>{
          if(ev.collider1()!==box.handle&&ev.collider2()!==box.handle)return
          const other=ev.collider1()===box.handle?ev.collider2():ev.collider1()
          const body=map.get(this.getCollider(other).parent().handle)
          if(body.id!==bedId)return
          const sign=(ev.collider2()===box.handle?1:-1)/hz
          const vector=xyz(ev.totalForce()).map(x=>x*sign)
          response.push({shape:colliders.get(other),magnitude:ev.totalForceMagnitude()/hz,vector})
        })
        let manifolds=0,points=0,solvers=0
        for(const p of actor)proxies[p.joint]=xyz(rb(p.id).translation())
        this.contactPairsWith(box,c=>{
          const spec=map.get(c.parent().handle)
          if(spec.actor!==id&&spec.id!==bedId)return
          this.contactPair(box,c,(m,flip)=>{
            if(spec.id===bedId){
              manifolds++
              points+=m.numContacts()
              solvers+=m.numSolverContacts()
            }
            const normal=xyz(m.normal()).map(x=>flip?x:-x)
            for(let k=0;k<m.numContacts();k++){
              const impulse=m.contactImpulse(k)
              if(!(impulse>0))continue
              const local=xyz(flip?m.localContactPoint2(k):m.localContactPoint1(k))
              const shape=colliders.get(c.handle)
              const err=Math.max(...local.map((v,i)=>Math.abs(v)-size[i]*.5))*1000
              assert(Math.abs(err)<.1)
              if(spec.id===bedId){
                const anchor=flip?m.localContactPoint1(k):m.localContactPoint2(k)
                const point=new Vector3().copy(anchor).applyQuaternion(new Quaternion().copy(c.rotation())).add(c.translation())
                floorHits.push({normal,impulse})
                anchors.push({shape,normal,impulse,local,xyz:point.toArray(),solverGapMM:m.contactDist(k)*1e3})
                continue
              }
              assert(!ignore)
              const joint=spec.joint
              impulses[joint]=(impulses[joint]??0)+impulse
              all.push({joint,shape,impulse,normal,local,residualMM:err,solverGapMM:m.contactDist(k)*1e3})
              if(impulse>1e-7){
                const f=forces[joint]??={sum:0,vector:[0,0,0]}
                f.sum+=impulse
                for(let j=0;j<3;j++)f.vector[j]+=impulse*normal[j]
              }
            }
          })
        })
        log.push({box:position,forces,proxies})
        if(!ignore){
          const record={tick,time,box:{position,rotation,size},floor:floorHits}
          submitted.push(record)
          if(all.length)hits.push({tick,time,hits:impulses})
          support.push({time,anchors,response,manifolds,points,solvers})
          steps.push({before,position,rotation,hits:all,impulses})
        }
      }
    }
    const api={...R,World:Witness}
    if(!mesh)return build(api,config)
    const bed=bedBackend(api,config)
    return build(bed.api,bed.config)
  }
  const tl=createTake(structuredClone(take),{rigid:factory})
  try{
    for(tick=0;tick<tl.length;tick++){
      steps=[]
      const f=tl.at(tick),a=f.actors.find(a=>a.id===id)
      const row=proof.frames[tick]
      assert.equal(row.tick,tick)
      assert.deepEqual(a.joints,row.joints)
      if(ignore)continue
      assert.equal(steps.length,per)
      const b=f.bodies.find(b=>b.id===boxId).proxies[0]
      const box={position:b.position,rotation:b.rotation,size:b.size}
      assert.deepEqual(box,row.box)
      assert(Math.hypot(...b.position.map((v,j)=>v-steps.at(-1).position[j]))<1e-6)
      const selected=f.channels.rigid.contacts.filter(c=>[c.a,c.b].includes(boxId)&&actor.some(p=>[c.a,c.b].includes(p.id)))
      assert.deepEqual(selected,row.contacts)
      for(const p of actor){
        const j=selected.reduce((t,c)=>t+([c.a,c.b].includes(p.id)?c.impulse:0),0)
        assert(Math.abs(j-steps.reduce((t,x)=>t+(x.impulses[p.joint]??0),0))<1e-5)
      }
      frames.push({tick,joints:a.joints,box,substeps:steps})
      joints.push(a.joints)
    }
  }finally{tl.dispose()}
}
render(false)
render(true)
assert.equal(controls.free.length,submitted.length)
assert.equal(submitted.length,take.frames.length*per)
let evidence='actor',response
if(process.argv.includes('--bed')){
  assert.deepEqual(submitted,await read('.steps.json'))
  assert.deepEqual(hits,await read('.hits.json'))
  if(process.argv.includes('--forces')){
    const measured=support.map(s=>({time:s.time,points:s.points,solver:s.solvers,
      force:s.response.map(e=>({impulse:e.vector,sum:e.magnitude}))}))
    const encoded=JSON.stringify(measured)
    assert.deepEqual(JSON.parse(encoded),await read('.response.json'))
    response=sha(encoded)
  }
  evidence='bed'
}
if(process.argv.includes('--clearance')){
  const given=await read('.contact.json')
  const measured=frames.flatMap(f=>f.substeps).map((s,i)=>({
    t:support[i].time,hits:s.hits.filter(h=>h.impulse>=1e-7).map(h=>[h.joint,h.shape,h.impulse,h.normal,h.solverGapMM]),
    walls:support[i].anchors.filter(h=>h.impulse>=1e-7&&Math.abs(h.normal[1])<.5).map(h=>[h.shape,h.impulse,h.normal])
  })).filter(s=>s.hits.length)
  assert.deepEqual(measured,given.map(r=>({t:r.t,hits:r.hits.map(h=>[h.joint,h.shape,h.impulse,h.normal,h.solverGap]),
    walls:r.walls.map(h=>[h.shape,h.impulse,h.normal])})))
  evidence='clearance'
}
const feet=Object.fromEntries(actor.filter(p=>p.joint.endsWith('Foot')&&p.shapes?.length>1).map(p=>[p.joint,p.shapes]))
const rig=mannequin(joints,fps,feet),crate=block('Box',frames[0].box.size,[.5,.5,.5])
const b64=value=>Buffer.from(value).toString('base64')
const data={source,proof:sha(JSON.stringify(proof)),id,boxId,frames,fps,hz,actorAsset:sha(rig.bytes),actor:b64(rig.bytes),box:b64(crate)}
const verification={source,evidence,bedId,response,mode:mesh?.edgeMode??'boxes',hits:sha(JSON.stringify(hits)),
  steps:sha(JSON.stringify(submitted)),count:hits.length,total:submitted.length}
process.stdout.write(JSON.stringify({data,controls,support,verification}))
