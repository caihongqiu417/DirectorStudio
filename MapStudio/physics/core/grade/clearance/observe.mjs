import {createRequire} from 'node:module'
import {createTake} from '../../../index.mjs'
import {build} from '../../../rigid/world.mjs'
import {solve} from '../recouple/index.mjs'
import {sub,mul,rotate,inv,mix,dot} from '../../../actors/math.mjs'
const R=createRequire(import.meta.url)('@dimforge/rapier3d-compat')
const vec=p=>[p.x,p.y,p.z]
const pose=b=>({position:vec(b.translation()),rotation:[...vec(b.rotation()),b.rotation().w]})
const count=(rb,c)=>{for(let i=0;i<rb.numColliders();i++)if(rb.collider(i).handle===c.handle)return i;throw Error('未知碰撞体')}

export function gap(center,r,box){
  const p=rotate(inv(box.rotation),sub(center,box.position))
  const d=p.map((x,i)=>Math.abs(x)-box.size[i]/2)
  return (Math.hypot(...d.map(v=>Math.max(0,v)))+Math.min(0,Math.max(...d))-r)*1000
}

export async function observe(take,{id,boxId}){
  const steps=[]
  function rigid(config){
    const specs=[...config.bodies,...config.proxies],bodies=new Map(),types=new Map()
    let i=0
    class Tap extends R.World{
      createRigidBody(...args){
        const b=super.createRigidBody(...args)
        const spec=specs[i++]
        bodies.set(spec.id,b.handle);types.set(b.handle,spec)
        return b
      }
      step(...args){
        super.step(...args)
        const crate=this.getRigidBody(bodies.get(boxId))
        const c=crate.collider(0)
        if(crate.numColliders()!==1||c.shapeType()!==R.ShapeType.Cuboid)throw Error('需要单一箱体')
        const box={...pose(c),size:mul(vec(c.halfExtents()),2)}
        const hits=[],support=[]
        this.contactPairsWith(c,other=>{
          const rb=other.parent(),part=types.get(rb.handle)
          this.contactPair(c,other,(m,flipped)=>{
            for(let k=0;k<m.numContacts();k++){
              const impulse=m.contactImpulse(k)
              if(impulse<1e-7)continue
              const normal=mul(vec(m.normal()),flipped?1:-1)
              const shape=count(rb,other)
              if(part.actor!==id){support.push({id:part.id,shape,impulse,normal});continue}
              const hit={joint:part.joint,shape,impulse,normal,solverGap:m.contactDist(k)*1000}
              if(other.shapeType()===R.ShapeType.Ball){
                const center=vec(other.translation())
                Object.assign(hit,{center,radius:other.radius(),physical:gap(center,other.radius(),box)})
              }
              hits.push(hit)
            }
          })
        })
        steps.push({box,hits,support})
      }
    }
    return build({...R,World:Tap},config)
  }
  const result=await solve(take,{id,boxId},t=>createTake(t,{rigid}))
  const hz=take.systems.rigid.hz,n=hz/take.fps
  if(!Number.isInteger(n)||n*take.frames.length!==steps.length)throw Error('物理步数不符')
  let total=0,good=0,best=0,loaded=0,footPeak=0
  const grouped={}
  for(const [i,row] of steps.entries()){
    const t=row.t=(i+1)/n-1
    const a=result.raw.frames[Math.max(0,Math.floor(t))].joints
    const b=result.raw.frames[Math.ceil(t)].joints
    let impulse=0
    for(const hit of row.hits){
      const key=hit.joint+'/'+hit.shape
      const group=grouped[key]??={count:0,impulse:0}
      group.count++;group.impulse+=hit.impulse
      impulse+=hit.impulse
      if(!hit.joint.endsWith('Foot')||!hit.center)continue
      const p=take.systems.rigid.proxies.find(p=>p.actor===id&&p.joint===hit.joint)
      const toe=hit.joint.replace(/Foot$/,'Toes')
      if(hit.shape!==p.shapes.length-1)continue
      const target=mix(a[toe],b[toe],Math.max(0,t%1))
      hit.target=gap(target,hit.radius,row.box)
      hit.lag=dot(sub(target,hit.center),hit.normal)*1000
      footPeak=Math.max(footPeak,-hit.target)
    }
    total+=impulse
    loaded+=+(impulse>0)
    good=impulse>0?good+1:0
    best=Math.max(best,good)
  }
  const frameTotal=result.raw.frames.reduce((s,f)=>s+f.contacts.reduce((x,c)=>x+c.impulse,0),0)
  if(Math.abs(total-frameTotal)>1e-4)throw Error('子步及作品帧冲量不一致')
  return {...result,steps,stats:{total,loaded,best,footPeak,grouped}}
}
