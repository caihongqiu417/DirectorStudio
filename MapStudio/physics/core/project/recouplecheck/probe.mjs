// Observe actual Rapier contact anchors and replay independently from submitted data.
import {createRequire} from 'node:module'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {createTake} from '../../../index.mjs'
import {build} from '../../../rigid/world.mjs'
import {mannequin,block} from '../terrain/geometry.mjs'

const R=createRequire(import.meta.url)('@dimforge/rapier3d-compat')
const sha=b=>createHash('sha256').update(b).digest('hex')
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
check(R.version()==='0.21.0','刚体版本不符')
const xyz=v=>[v.x,v.y,v.z]
const pose=c=>{
  const r=c.rotation()
  return {position:xyz(c.translation()),rotation:[r.x,r.y,r.z,r.w]}
}
const close=(a,b,tol=1e-6)=>a?.length===b?.length&&a.every((x,i)=>Number.isFinite(x)&&Math.abs(x-b[i])<=tol)
const samePose=(a,b)=>close(a.position,b.position)&&(close(a.rotation,b.rotation)||close(a.rotation,b.rotation.map(x=>-x)))
const bytes=await readFile(process.argv[2]),take=JSON.parse(bytes)
const {actor:id,crate:boxId}=take.metadata.port.extras
const result=process.argv[3]?JSON.parse(await readFile(process.argv[3])):null
if(result){
  check([sha(bytes),sha(JSON.stringify(take))].includes(result.source),'候选未对应当前原作')
  check(result.id===id&&result.boxId===boxId&&result.fps===take.fps&&
    result.frames.length===take.frames.length,'候选镜头或时基不匹配')
}
const sources=take.systems.rigid.proxies.filter(p=>p.actor===id)
const jointOf=new Map(sources.map(p=>[p.id,p.joint]))
let substeps
function trace(config){
  const all=[...config.bodies,...config.proxies],byId=new Map(),byHandle=new Map()
  let i=0
  class Trace extends R.World{
    createRigidBody(...args){
      const b=super.createRigidBody(...args)
      const name=all[i++].id
      byId.set(name,b.handle);byHandle.set(b.handle,name)
      return b
    }
    step(...args){
      const body=this.getRigidBody(byId.get(boxId)),box=body.collider(0)
      check(body.numColliders()===1&&box.shapeType()===R.ShapeType.Cuboid,'只支持一个长方体箱子')
      const before=pose(box)
      super.step(...args)
      const hits=[],impulses={}
      this.contactPairsWith(box,other=>{
        const key=byHandle.get(other.parent().handle)
        if(!jointOf.has(key))return
        const joint=jointOf.get(key)
        this.contactPair(box,other,(m,flipped)=>{
          for(let k=0;k<m.numContacts();k++){
            const impulse=m.contactImpulse(k)
            if(!(impulse>0))continue
            const anchor=flipped?m.localContactPoint2(k):m.localContactPoint1(k)
            check(anchor,'找不到箱面受力点')
            const local=xyz(anchor)
            const residual=Math.max(...xyz(box.halfExtents()).map((h,j)=>Math.abs(local[j])-h))
            check(Math.abs(residual)<.0001,'受力点不在箱表面')
            hits.push({joint,impulse,local,residualMM:residual*1000,solverGapMM:m.contactDist(k)*1000})
            impulses[joint]=(impulses[joint]??0)+impulse
          }
        })
      })
      substeps.push({...pose(box),before,hits,impulses})
    }
  }
  return build({...R,World:Trace},config)
}
const tl=createTake(take,{rigid:trace}),frames=[]
let previous=null
try{
  for(let tick=0;tick<tl.length;tick++){
    substeps=[]
    const f=tl.at(tick),r=f.channels.rigid
    const actor=f.actors.find(a=>a.id===id), body=f.bodies.find(b=>b.id===boxId)
    const box=body?.proxies[0]
    check(actor&&box?.kind==='box'&&body.proxies.length===1,'缺少演员或单箱体')
    check(substeps.length===r.steps&&samePose(substeps.at(-1),box),'箱子步数或末姿不符')
    for(const state of substeps){
      check(!previous||samePose(previous,state.before),'箱子轨迹不连续')
      previous=state
    }
    const contacts=r.contacts.filter(c=>[c.a,c.b].includes(boxId)&&(jointOf.has(c.a)||jointOf.has(c.b)))
    for(const p of sources){
      const impulse=contacts.reduce((s,c)=>s+([c.a,c.b].includes(p.id)?c.impulse:0),0)
      const measured=substeps.reduce((s,step)=>s+(step.impulses[p.joint]??0),0)
      check(Math.abs(impulse-measured)<1e-5,'求解子步与作品帧冲量合计不符')
    }
    if(result){
      const proof=result.frames[tick]
      check(proof.tick===tick&&samePose(proof.box,box)&&close(proof.box.size,box.size),'箱轨不同 F'+tick)
      check(Object.keys(actor.joints).every(k=>close(proof.joints[k],actor.joints[k])),'骨点未进入求解 F'+tick)
      if(proof.contacts)check(JSON.stringify(proof.contacts)===JSON.stringify(contacts),'接触记录不一致 F'+tick)
    }
    frames.push({tick,joints:actor.joints,substeps,box:{position:box.position,rotation:box.rotation,size:box.size}})
  }
}finally{tl.dispose()}
const feet=Object.fromEntries(sources.filter(p=>p.joint.endsWith('Foot')&&p.shapes?.length>1).map(p=>[p.joint,p.shapes]))
const rig=mannequin(frames.map(f=>f.joints),take.fps,feet)
const obj=block('Box',frames[0].box.size,[.5,.5,.5])
const b64=x=>Buffer.from(x).toString('base64')
process.stdout.write(JSON.stringify({source:sha(bytes),canonical:sha(JSON.stringify(take)),id,boxId,
  proof:result?sha(JSON.stringify(result)):null,frames,fps:take.fps,hz:take.systems.rigid.hz,
  supports:take.metadata.grade.supports,actorAsset:sha(rig.bytes),actor:b64(rig.bytes),box:b64(obj)}))
