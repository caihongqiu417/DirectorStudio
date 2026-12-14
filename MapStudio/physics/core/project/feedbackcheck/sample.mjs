// Trace the SDK solver in an isolated process. No patching shared modules or Player.
import {createRequire} from 'node:module'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {createTake} from '../../../index.mjs'
import {build} from '../../../rigid/world.mjs'
import {segmentGap} from '../../grade/recheck/fit/gap.mjs'
import {mannequin,block} from '../terrain/geometry.mjs'
import {add,rotate,dist} from '../../../actors/math.mjs'

const hash=data=>createHash('sha256').update(data).digest('hex')
const check=(ok,label)=>{if(!ok)throw Error(label)}
const R=createRequire(import.meta.url)('@dimforge/rapier3d-compat')
check(R.version()==='0.21.0','需要与 SDK 一致的刚体求解器')
const xyz=v=>[v.x,v.y,v.z]
const xyzw=v=>[v.x,v.y,v.z,v.w]
const source=await readFile(process.argv[2])
const take=JSON.parse(source)
const id=take.metadata.port.extras.actor,boxId=take.metadata.port.extras.crate
const cfg=take.systems.rigid, specs=cfg.proxies.filter(p=>p.actor===id)
const ids=new Map(specs.map(p=>[p.id,p.joint]))
const candidate=process.argv[3]?JSON.parse(await readFile(process.argv[3])):null
const sha=hash(source), canonical=hash(JSON.stringify(take))
if(candidate){
  check(candidate.id===id&&candidate.boxId===boxId&&candidate.fps===take.fps&&
    candidate.frames?.length===take.frames.length,'候选与镜头标识、帧率或长度不一致')
  const key=[candidate.source,candidate.sourceHash].find(s=>typeof s==='string'&&/^[a-f0-9]{64}$/i.test(s))
  check(key===sha||key===canonical,'候选原作摘要不符')
}

let substeps=[],corrected=0
// build() creates the configured bodies before its proxies. Validate the observed
// body by comparing every end-of-frame pose to the public SDK output below.
function capture(config){
  const all=[...config.bodies,...config.proxies]
  const handles=new Map()
  let index=0
  class ObservedWorld extends R.World{
    createRigidBody(...args){
      const body=super.createRigidBody(...args)
      handles.set(all[index++].id,body.handle)
      return body
    }
    step(...args){
      super.step(...args)
      const b=this.getRigidBody(handles.get(boxId)),shape=b.collider(0)
      check(b.numColliders()===1,'只支持一个长方体的箱子')
      const impulses={}
      this.contactPairsWith(shape,other=>{
        const proxy=other.parent()
        const spec=specs.find(p=>handles.get(p.id)===proxy.handle)
        if(!spec)return
        this.contactPair(shape,other,m=>{
          for(let i=0;i<m.numContacts();i++){
            const value=m.contactImpulse(i)
            if(value>0)impulses[spec.joint]=(impulses[spec.joint]??0)+value
          }
        })
      })
      substeps.push({position:xyz(shape.translation()),rotation:xyzw(shape.rotation()),impulses})
    }
  }
  return build({...R,World:ObservedWorld},config)
}

const firstHalf=new Map()
function measuredProxy(proxy,spec,joints,box){
  const {position,rotation,error}=proxy
  const a=joints[spec.joint], b=spec.end?joints[spec.end]:a
  if(!firstHalf.has(spec.id))firstHalf.set(spec.id,spec.end?(spec.halfHeight??dist(a,b)*.5):0)
  const parts=spec.shapes??[{type:spec.end?'capsule':'sphere',radius:spec.radius,
    halfHeight:firstHalf.get(spec.id)}]
  const shapes=parts.map(s=>{
    check(['sphere','capsule'].includes(s.type),'不支持的受力体')
    const point=y=>{
      const offset=[0,y,0]
      const local=add(s.offset??[0,0,0],s.rotation?rotate(s.rotation,offset):offset)
      return add(position,rotate(rotation,local))
    }
    const x=point(-(s.halfHeight??0)),y=point(s.halfHeight??0)
    return {a:x,b:y,radius:s.radius,gapMM:segmentGap(x,y,s.radius,s.radius,box)*1000}
  })
  const impulse=substeps.reduce((sum,k)=>sum+(k.impulses[spec.joint]??0),0)
  return {joint:spec.joint,end:spec.end,centre:position,centreErrorMM:error*1000,
    startErrorMM:dist(a,shapes[0].a)*1000,endErrorMM:dist(b,shapes[0].b)*1000,
    gapMM:Math.min(...shapes.map(s=>s.gapMM)),impulse,shapes}
}
const tl=createTake(take,{rigid:capture})
const frames=[]
try{
  for(let tick=0;tick<tl.length;tick++){
    substeps=[]
    const f=tl.at(tick),rigid=f.channels.rigid
    const p=f.bodies.find(b=>b.id===boxId).proxies[0]
    check(p.kind==='box'&&substeps.length===rigid.steps,'缺失刚体子步')
    const box={position:p.position,rotation:p.rotation,size:p.size}
    const match=b=>b?.position?.length===3&&b.rotation?.length===4&&dist(b.position,p.position)<1e-5&&
      Math.min(...[1,-1].map(sign=>Math.hypot(...b.rotation.map((v,i)=>v-sign*p.rotation[i]))))<1e-5
    check(match(substeps.at(-1)),'最后子步不是同一箱体')
    const original=f.actors.find(a=>a.id===id).joints
    let joints=original
    if(candidate){
      const row=candidate.frames[tick]
      check(row.tick===tick&&match(row.box)&&dist(row.box.size,p.size)<1.e-7,'候选改变了箱体轨迹 F'+tick)
      joints=row.joints
      for(const k of Object.keys(original)){
        check(joints[k]?.length===3&&joints[k].every(Number.isFinite),'缺骨点 '+k)
        corrected=Math.max(corrected,dist(joints[k],original[k])*1000)
      }
    }
    const proxies=specs.map(s=>measuredProxy(rigid.proxies.find(q=>q.id===s.id),s,original,box))
    for(const proxy of proxies){
      const impulse=rigid.contacts.filter(c=>[c.a,c.b].includes(boxId)&&
        (ids.get(c.a)===proxy.joint||ids.get(c.b)===proxy.joint)).reduce((s,c)=>s+c.impulse,0)
      check(Math.abs(impulse-proxy.impulse)<1.e-5,'接触子步与合计不符')
    }
    frames.push({tick,box,original,joints,substeps,proxies})
  }
}finally{tl.dispose()}
const feet=Object.fromEntries(specs.filter(p=>p.joint.endsWith('Foot')&&p.shapes?.length>1).map(p=>[p.joint,p.shapes]))
const rig=mannequin(frames.map(f=>f.joints),take.fps,feet)
const crate=block('Box',frames[0].box.size,[.5,.5,.5])
const b64=b=>Buffer.from(b).toString('base64')
const result={source:sha,canonical,id,boxId,fps:take.fps,hz:cfg.hz,correctedMM:corrected,frames,
  candidate:candidate?hash(JSON.stringify(candidate)):null,
  supports:take.metadata.grade.supports,actorAsset:hash(rig.bytes),actor:b64(rig.bytes),box:b64(crate)}
process.stdout.write(JSON.stringify(result))
