/** Plain ESM host. Use a terrain sampler from your own editor in place of sample. */
import assert from 'node:assert/strict'
import {createProject,readProject,writeProject,createResponses,createLocomotion,createGroundprint,
  interactionSettings} from '@director-studio/sdk'

const sample=(x,z)=>({height:0,normal:{x:0,y:1,z:0},material:z<2?'snow':'grass',water:null})
const settings=interactionSettings({rules:[{when:'cast',on:'grass',skillId:'frost',
  radius:1.6,duration:2,strength:1,effect:'ice'}]})
const file=writeProject(createProject({environment:new TextEncoder().encode(JSON.stringify(settings))}))
const config=JSON.parse(new TextDecoder().decode(readProject(file).environment))
const env=createResponses({surface:sample,config})
const motor=createLocomotion({surface:env.surface})
const prints=createGroundprint({surface:env.surface})
motor.reset({x:0,z:0})
const dt=1/60
for(let frame=0;frame<90;frame++){
  const p=motor.step(dt,{x:0,z:1,speed:2.5})
  const actors=[{...p,id:'one',yaw:0,vx:0,vz:p.velocity.z}]
  const {hits}=env.step(dt,{actors})
  prints.step(dt,{actors,hits})
}
const p=motor.state
assert.ok(prints.marks.length>0)
assert.equal(env.surface(p.x,p.z).material,'grass')
const events=[{type:'cast',skillId:'frost',x:p.x,y:p.y,z:p.z}]
const {created}=env.step(dt,{events})
assert.equal(created[0].effect,'ice')
assert.equal(env.surface(p.x,p.z).material,'ice')
assert.equal(env.surface(p.x+2,p.z).material,'grass')
for(let i=0;i<121;i++)env.step(dt)
assert.equal(env.surface(p.x,p.z).material,'grass')
console.log('Footprints:',prints.marks.length,'Grass → ice → grass OK')
