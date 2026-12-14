import {createRequire} from 'node:module'
import {createTake} from '../../../index.mjs'
import {build} from '../../../rigid/world.mjs'
import {solve} from '../recouple/index.mjs'

const R=createRequire(import.meta.url)('@dimforge/rapier3d-compat')

// Observe post-step manifolds directly. An aggregate per work frame cannot
// tell whether there were unloaded steps between the first and last hit.
export async function trace(take,options){
  const {boxId,id}=options
  const rows=[]
  let tick
  function rigid(config){
    const all=[...config.bodies,...config.proxies]
    const ids=new Map()
    let index=0,crate
    class Capture extends R.World{
      createRigidBody(...args){
        const b=super.createRigidBody(...args)
        const spec=all[index++]
        if(spec.id===boxId)crate=b.handle
        if(spec.actor===id)ids.set(b.handle,spec.joint)
        return b
      }
      step(...args){
        super.step(...args)
        const shape=this.getRigidBody(crate).collider(0)
        const hits={}
        this.contactPairsWith(shape,other=>{
          const name=ids.get(other.parent().handle)
          if(!name)return
          this.contactPair(shape,other,m=>{
            for(let k=0;k<m.numContacts();k++){
              const v=m.contactImpulse(k)
              if(v>0)hits[name]=(hits[name]??0)+v
            }
          })
        })
        rows.push({tick,hits})
      }
    }
    return build({...R,World:Capture},config)
  }
  const open=t=>{
    const tl=createTake(t,{rigid})
    return {length:tl.length,at:i=>{tick=i;return tl.at(i)},dispose:()=>tl.dispose()}
  }
  const version=await solve(take,options,open)
  const substeps=take.systems.rigid.hz/take.fps
  if(rows.length!==substeps*take.frames.length)throw Error('物理子步计数异常')
  const hits=rows.filter(r=>Object.keys(r.hits).length)
  const intervals=[]
  let prev
  for(const [i,row] of rows.entries()){
    const t=(i+1)/substeps-1
    row.time=t
    if(!Object.keys(row.hits).length){prev=null;continue}
    if(!prev){
      prev={first:t,last:t,count:0,impulse:0}
      intervals.push(prev)
    }
    prev.count++
    prev.last=t
    prev.impulse+=Object.values(row.hits).reduce((a,b)=>a+b,0)
  }
  const total=intervals.reduce((s,v)=>s+v.impulse,0)
  const fromFrame=version.raw.frames.reduce((s,r)=>s+r.contacts.reduce((v,c)=>v+c.impulse,0),0)
  if(Math.abs(total-fromFrame)>1e-4)throw Error('施力细分与原求解输出不符')
  const loaded=hits.length
  const longest=Math.max(0,...intervals.map(v=>v.count))
  return {...version,hits,pressure:{loaded,longest,total,intervals}}
}
