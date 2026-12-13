// Test-only observer. Record the prop immediately after every solver step
// on the first forward pass, before the workbench tests random seeks.
import R from '@dimforge/rapier3d-compat'
import {build} from '../../../rigid/world.mjs'
import {pose} from '../../../rigid/math.mjs'
import {createTake} from '../../take.mjs'
import {contactPose} from '../contact/model.mjs'
await R.init()
export function trace(take,subframes){
  const id=take.native.id
  const index=take.systems.rigid.bodies.findIndex(b=>b.id===id)
  if(index<0)throw Error('Missing tracked prop')
  let forward=true,tick=-1,step=0,steps=0
  class Observed extends R.World{
    created=0
    createRigidBody(desc){
      const rb=super.createRigidBody(desc)
      if(this.created++===index)this.tracked=rb
      return rb
    }
    step(...args){
      const result=super.step(...args)
      if(forward){
        const state=contactPose(take,{tick,bodies:[{id,...pose(this.tracked)}]})
        subframes.push({...state,steps,step:++step})
      }
      return result
    }
  }
  return createTake(take,{rigid:cfg=>{
    const engine=build({...R,World:Observed},cfg)
    return {...engine,step(frame){
      if(frame.tick!==tick+1)forward=false
      tick=frame.tick
      steps=Math.ceil(frame.dt*cfg.hz-1e-9)
      step=0
      return engine.step(frame)
    }}
  }})
}
