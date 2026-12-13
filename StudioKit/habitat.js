import {createFieldView} from './field-view.js'
import {createCanopyView} from './canopy-view.js'
import {createGroundprintView} from './groundprint-view.js'
import {createWindView} from './wind-view.js'
import {createFoleyView} from './foley-view.js'
import {createSurfaceView} from './surface-view.js'
import {createStanceView} from './stance-view.js'
export {createPanel} from './interaction-panel.js'

// Instantiate in the renderer's window. Views own no project state and are disposed in reverse order.
export function createHabitat(stage,sdk,settings={}){
  settings=sdk.interactionSettings(settings)
  const stack=[],own=v=>{stack.push(v);return v}
  const originalFog=stage.scene.fog
  function dispose(){
    for(const v of stack.splice(0).reverse())v.dispose()
    stage.scene.fog=originalFog
  }
  try{
    const obstacles=(stage.obstacles??[]).map(o=>({...o,half:[o.half.x,o.half.z]}))
    const wind=sdk.createWind({surface:stage,obstacles})
    const response=sdk.createResponses({surface:stage.surface,config:settings})
    const {surface}=response
    const windAt=(x,y,z)=>response.windAt(x,y,z,wind.sample(x,y,z))
    const waterAt=(x,z)=>stage.waterAt&&stage.waterAt(x,z)==null?null:surface(x,z).water
    const field=own(createFieldView(stage,{createField:sdk.createField,surface,waterAt,windAt,
      skipMarks:['snow','sand','mud','soil']}))
    const ground=own(createGroundprintView(stage,{createGroundprint:sdk.createGroundprint,surface}))
    const air=own(createWindView(stage,{wind:{...wind,sample:windAt}}))
    const stance=own(createStanceView(stage,{createStance:sdk.createStance,surface,windAt}))
    const canopy=own(createCanopyView(stage,{createCanopy:sdk.createCanopy,surface,windAt}))
    const sound=own(createFoleyView(stage,{createFoley:sdk.createFoley,surface,volume:settings.volume}))
    const terrain=own(createSurfaceView(stage,{surface,windAt}))
    const motor=sdk.createLocomotion({...stage,surface})
    const prior=new Map()
    let input,config,travel,frame
    function beforePose(){canopy.beforePose();stance.beforePose()}
    function reset(position){
      beforePose()
      input=null
      for(const unit of stack)unit.reset?.()
      prior.clear();wind.reset();response.reset();travel=0;frame=0
      if(position)motor.reset(position)
    }
    function configure(next,position){
      response.configure(next);config=response.config
      beforePose()
      stance.setEnabled(config.procedural)
      sound.setVolume(config.volume)
      stage.scene.fog=config.weather==='fog'?new stage.THREE.FogExp2(0xd0d6d5,.036):originalFog
      reset(position)
    }
    configure(settings)
    function move(dt,p,controls){
      if(!motor.state)motor.reset(p)
      const pos=motor.state
      if(Math.hypot(p.x-pos.x,p.z-pos.z)>.0001)motor.warp(p)
      const site=surface(p.x,p.z,p.y)
      const speed=controls.speed*({snow:.79,mud:.71,sand:.86,water:.74}[site.material]??1)
      return motor.step(dt,{...controls,speed})
    }
    function step(dt,poses,events=[],motion=motor.state){
      if(!(dt>0&&dt<=1)||!poses.length||!motion)throw Error('请先设置角色站位，并以正数秒更新姿态')
      const actors=poses.map(({actor,point,action},i)=>{
        const last=prior.get(point.id)??point
        const vx=(point.x-last.x)/dt,vz=(point.z-last.z)/dt,vy=(point.y-last.y)/dt
        const speed=Math.hypot(vx,vz)
        const ratio=speed>12?12/speed:1
        prior.set(point.id,{x:point.x,y:point.y,z:point.z})
        return {id:point.id,root:actor.root,yaw:actor.root.rotation.y,action,
          x:point.x,y:point.y,z:point.z,vx:vx*ratio,vy,vz:vz*ratio,
          grounded:i===0?motion.grounded:true,swimming:i===0&&motion.swimming}
      })
      const player=actors[0]
      const movement=motion.events.filter(e=>e.type!=='step').map(e=>({...player,...e}))
      const out=response.step(dt,{actors,events:[...events,...movement]})
      const weather=out.weather
      wind.step(dt,{actors,wind:weather.wind})
      const local=windAt(player.x,player.y+1,player.z)
      input={...out,config,player,actors,wind:local,events:movement,listener:player}
      const contact=field.step(dt,input)
      ground.step(dt,input)
      input.prints=ground.simulation.marks
      input.profile=ground.simulation.profile
      stance.step(dt,{...input,events:[...movement,...events]})
      canopy.step(dt,input)
      sound.step(dt,input)
      travel+=Math.hypot(player.vx,player.vz)*dt
      frame++
      return {site:surface(player.x,player.z,player.y),motion,wind:local,zones:out.zones.length,
        created:out.created,travel,frame,marks:contact.marks?.length??0,prints:ground.simulation.marks.length,
        wet:contact.feedback?.[0]?.wetness??0,particles:contact.particles?.length??0}
    }
    function draw(dt){
      if(!input)return
      ground.draw();field.draw();stance.draw();canopy.draw()
      if(!config.procedural)canopy.beforePose()
      terrain.draw(dt,input)
      air.draw(dt,input)
    }
    return {configure,move,step,draw,beforePose,reset,surface,windAt,dispose,unlock:()=>sound.unlock().catch(()=>{}),
      pause:value=>sound.setPaused(value),get config(){return response.config}}
  }catch(error){dispose();throw error}
}
