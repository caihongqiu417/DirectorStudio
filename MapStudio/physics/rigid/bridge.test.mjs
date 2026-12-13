// Optional smoke tests against the neighbouring source modules. No project data needed.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createSystem} from './index.mjs'
import {createSystem as recognize, rigidCommands} from '../grasp/index.mjs'
import {rigidInputs} from '../scene/index.mjs'

const rotation=[0,0,0,1], dt=1/24
function sampleScene() {
  const item=(id,position,size)=>({id,position,rotation,poseSource:'placement',
    proxies:[{kind:'box',size,rotation,position}],material:{friction:.6,restitution:0}})
  const scene=rigidInputs({bodies:[item('table',[0,-.05,0],[2,.1,2]),item('package',[0,.1,0],[.2,.2,.2])]})
  assert.deepEqual(scene.skipped,[])
  Object.assign(scene.bodies[1],{mode:'dynamic',mass:1.1})
  return scene.bodies
}

for(const mode of ['commands','constraints'])test('Scene → automatic closing hand → rigid '+mode,()=>{
  const bodies=sampleScene(), hand=recognize({grips:{package:[{id:'top',position:[0,.1,0]}]}})
  const physics=createSystem({bodies,proxies:[{id:'wrist',actor:'A',joint:'LeftHand',radius:.05}]})
  let live=bodies, feedback=[]
  const log=[], heights=[]
  try {
    for(let tick=0;tick<56;tick++) {
      const height=Math.min(.25,Math.max(0,(tick-10)*.015))
      const center=[0,.25+height,0], pad=[0,.2+height,0]
      const aperture=tick<3||tick>=35 ? .09 : .032
      const actors=[{id:'A',joints:{LeftHand:center},hands:{left:{palm:pad,fingers:{
        thumb:[[-aperture/2,.2+height,0]],index:[[aperture/2,.2+height,0]]}}}}]
      const input={tick,dt,time:tick*dt,actors,bodies:live,events:feedback}
      const grasp=hand.step(input)
      const commands=mode==='commands'?rigidCommands(grasp.events,()=> 'wrist'):[]
      const out=physics.step({...input,channels:mode==='constraints'?grasp.channels:{},events:commands})
      live=out.bodies
      feedback=out.events
      log.push(...grasp.events,...feedback)
      heights.push(live.find(b=>b.id==='package').position[1])
    }
    assert.ok(log.some(e=>e.type==='grasp.acquire'))
    assert.ok(log.some(e=>e.type==='grasp.release'))
    assert.ok(!log.some(e=>e.type==='rigid.missed'))
    assert.ok(Math.max(...heights)>.34)
    assert.ok(Math.abs(heights.at(-1)-.1)<.002)
  }finally{physics.dispose()}
})
