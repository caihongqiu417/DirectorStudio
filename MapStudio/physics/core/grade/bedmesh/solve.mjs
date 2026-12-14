import {createRequire} from 'node:module'
import {createTake} from '../../../index.mjs'
import {build} from '../../../rigid/world.mjs'
import {solve} from '../recouple/index.mjs'
import {bedBackend} from './index.mjs'
const R=createRequire(import.meta.url)('@dimforge/rapier3d-compat')
const xyz=p=>[p.x,p.y,p.z]

export function backend(config,api=R){
  const mesh=config.bodies.some(b=>b.shapes?.some(s=>s.type==='bedmesh'))
  if(!mesh)return build(api,config)
  const bed=bedBackend(api,config)
  return build(bed.api,bed.config)
}

export async function observe(take,{id,boxId,floorId}){
  const steps=[],hits=[],response=[]
  const per=take.systems.rigid.hz/take.fps
  if(!Number.isInteger(per))throw Error('需要整数个子步')
  let tick
  function rigid(config){
    const specs=[...config.bodies,...config.proxies],parts=new Map()
    let i=0,crate
    class Audit extends R.World{
      createRigidBody(...a){
        const b=super.createRigidBody(...a)
        const s=specs[i++]
        if(s.id===boxId)crate=b.handle
        parts.set(b.handle,s)
        return b
      }
      createCollider(...args){
        const c=super.createCollider(...args)
        if(c.parent().handle===crate){
          c.setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS)
          c.setContactForceEventThreshold(0)
        }
        return c
      }
      step(...a){
        super.step(...a)
        const actor={},floor=[]
        const time=(steps.length+1)/per-1
        const box=this.getRigidBody(crate),shape=box.collider(0)
        if(box.numColliders()!==1||shape.shapeType()!==R.ShapeType.Cuboid)throw Error('测量对象应为单个箱体')
        // Triangle contacts can have an empty per-point impulse list.
        // Measure the event independently. Do not infer individual surface
        // normals or absence of force from a resultant alone.
        const event={time,points:0,solver:0,force:[]}
        a[0].drainContactForceEvents(e=>{
          if(e.collider1()!==shape.handle&&e.collider2()!==shape.handle)return
          const other=e.collider1()===shape.handle?e.collider2():e.collider1()
          if(parts.get(this.getCollider(other).parent().handle).id!==floorId)return
          const scale=(e.collider2()===shape.handle?1:-1)/config.hz
          event.force.push({impulse:xyz(e.totalForce()).map(x=>x*scale),sum:e.totalForceMagnitude()/config.hz})
        })
        response.push(event)
        this.contactPairsWith(shape,c=>{
          const other=c.parent(),s=parts.get(other.handle)
          if(s.id!==floorId&&s.actor!==id)return
          this.contactPair(shape,c,(m,flipped)=>{
            if(s.id===floorId){event.points+=m.numContacts();event.solver+=m.numSolverContacts()}
            for(let j=0;j<m.numContacts();j++){
              const f=m.contactImpulse(j)
              if(f<=0)continue
              if(s.actor===id)actor[s.joint]=(actor[s.joint]??0)+f
              if(s.id===floorId){
                const normal=xyz(m.normal()).map(n=>flipped?n:-n)
                floor.push({normal,impulse:f})
              }
            }
          })
        })
        const q=shape.rotation()
        steps.push({tick,time,box:{position:xyz(shape.translation()),rotation:[...xyz(q),q.w],
          size:xyz(shape.halfExtents()).map(n=>n*2)},floor})
        if(Object.keys(actor).length)hits.push({tick,time,hits:actor})
      }
    }
    return backend(config,{...R,World:Audit})
  }
  const result=await solve(take,{id,boxId},t=>{
    const tl=createTake(t,{rigid})
    return {length:tl.length,dispose:()=>tl.dispose(),at:i=>{tick=i;return tl.at(i)}}
  })
  if(steps.length!==take.frames.length*per)throw Error('漏子步')
  const side=steps.filter(s=>s.floor.some(f=>Math.abs(f.normal[1])<.25&&f.impulse>1e-7)).map(s=>s.time)
  let best=0,previous=-Infinity,n=0
  for(const h of hits){
    n=Math.abs((h.time-previous)*per-1)<1e-6?n+1:1
    best=Math.max(best,n)
    previous=h.time
  }
  const forces=response.filter(e=>e.force.some(v=>v.sum>1e-7)).length
  const resolved=response.filter(e=>e.solver>0).length
  return {raw:result.raw,hits,steps,response,metrics:{loaded:hits.length,best,forces,resolved,
    side:resolved?side:null,travel:result.measured.stats.travel}}
}
