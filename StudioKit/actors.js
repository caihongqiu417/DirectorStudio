import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {rigActor,humanoidChoices} from '../SkillStudio/motion/index.ts'
import {sampleHitResponse} from '../SkillStudio/motion/response.ts'
import {ensemble} from '../NpcSandbox/app/ensemble.mjs'

const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x))
const ease=x=>{x=clamp(x,0,1);return x*x*(3-2*x)}
function read(bytes){
  if(!bytes?.byteLength)return {}
  return JSON.parse(new TextDecoder().decode(bytes))
}

// The map owns world translation and yaw. Only phase, weight and the local
// skeleton are animated here. A teleport must never advance the gait cycle.
function performer(T,scene,name,body,sample,release){
  const root=new T.Group()
  root.name=name
  root.add(body)
  const previous=new T.Vector3()
  let current='',age=0,clock=0,distance=0,mix=0,walkingSpeed=0,disposed=false
  const colors=new Map()
  body.traverse(o=>{
    if(!o.isMesh)return
    o.receiveShadow=true
    for(const mat of [].concat(o.material))if(mat.emissive&&!colors.has(mat))
      colors.set(mat,[mat.emissive.clone(),mat.emissiveIntensity])
  })
  const warm=new T.Color(0xff7433),flash=warm.clone()
  function update(dt,action='idle',event={}){
    if(disposed)return
    dt=Number.isFinite(dt)?Math.max(0,dt):0
    event??={}
    const walking=action==='walk'
    const step=Math.hypot(root.position.x-previous.x,root.position.z-previous.z)
    if(walking){
      const speed=step>0&&step<=dt*8&&dt>0?step/dt:2.5
      if(current!=='walk')walkingSpeed=speed
      else walkingSpeed+=(speed-walkingSpeed)*(1-Math.exp(-15*dt))
      distance+=speed*dt
    }
    previous.copy(root.position)
    mix=clamp(mix+(walking?1:-1)*dt/.115,0,1)
    clock+=dt
    age=action===current?age+dt:0
    current=action
    const elapsed=Math.max(0,Number.isFinite(event.elapsed)?event.elapsed:age)
    const duration=Number.isFinite(event.duration)?Math.max(.05,event.duration):action==='hit'?.48:.86
    const response=action==='hit'?sampleHitResponse(.58*elapsed/duration,{profile:'heavy',side:.5}):null
    root.updateWorldMatrix(true,false)
    sample({clock,action,elapsed:Math.min(elapsed,duration),duration,event,distance,
      mix:ease(mix),speed:walkingSpeed,response})
    const pulse=response?.leanBack>0?Math.min(.38,response.leanBack):0
    flash.copy(warm).multiplyScalar(pulse)
    for(const [m,[color,intensity]] of colors){
      m.emissive.copy(color).multiplyScalar(intensity)
      if(pulse)m.emissive.add(flash)
      m.emissiveIntensity=1
    }
  }
  update(0)
  scene.add(root)
  return {root,name,update,dispose(){
    if(disposed)return
    disposed=true
    root.removeFromParent()
    release()
  }}
}

async function player(T,scene,project,name){
  const first=project.actors?.[0]
  const style=humanoidChoices.find(a=>a.id===first?.rig)??humanoidChoices[0]
  const data=await new GLTFLoader().loadAsync('/actors/'+style.id+'.glb')
  const rig=rigActor(style.id,data)
  const skill=project.skills?.find(s=>s.id===project.previewEntry)??project.skills?.[0]??{}
  const move=({clock,action,elapsed,duration,event,distance,mix,speed,response})=>{
    const casting=action==='cast'
    const attack=event.action??skill.action
    // The sprint clip spans 4.75 m per cycle. Use the 1.375 m walking
    // cycle at ordinary player speeds, with phase driven by travelled metres.
    const gait=speed<3.35?Math.min(1.5,speed):speed
    const pose={time:clock,action:mix>0?'move':'idle',speed:gait,distance,travelMix:mix,duration,
      power:event.power??skill.power??1,hand:event.hand??skill.hand??'right',release:clamp(event.release??skill.release??duration*.42,.02,duration-.02)}
    if(casting){
      pose.action=['cast','sweep','leap','gather'].includes(attack)?attack:'cast'
      pose.time=elapsed
      pose.melee=event.melee??skill.melee
      pose.amplitude=event.expression?.amplitude??skill.expression?.amplitude
      pose.weight=event.expression?.weight??skill.expression?.weight
    }else if(response){
      pose.action='hit';pose.time=response.poseTime;pose.duration=response.duration;pose.response=response
    }
    rig.sample(pose)
  }
  const actor=performer(T,scene,name||style.name,rig.root,move,rig.dispose)
  actor.point=rig.point
  return actor
}

function releaseModel(root){
  const resources=new Set()
  root.traverse(o=>{
    if(!o.isMesh)return
    resources.add(o.geometry)
    if(o.skeleton)resources.add(o.skeleton)
    for(const m of [].concat(o.material)){
      resources.add(m)
      for(const v of Object.values(m))if(v?.isTexture)resources.add(v)
    }
  })
  for(const item of resources){
    item.dispose()
    if(item.isTexture&&item.image?.close)item.image.close()
  }
}

async function companion(T,scene,doc){
  // Use the NPC workbench's fitted clothes, face, feet and two-bone solvers.
  // One neutral cue supplies a partner for the original gaze and breathing code.
  const space=new T.Group()
  const place=await ensemble(space,null,true)
  const person=doc.cast?.[1]??doc.cast?.[0]??{name:'阿翎',appearance:'scholar'}
  const cast=[{...person,id:'companion'},{id:'viewer',name:'旅人',appearance:'pilot'}]
  const cue={frame:0,frames:7200,actor:cast[0].id,target:cast[1].id,text:'',pcm:'',action:'listen'}
  const take={version:1,cast,fps:30,cues:[cue],frames:cue.frames}
  const {person:actor}=place(take,0,1,cue,0,240)[0]
  const local=new T.Group()
  local.add(actor.body)
  const partner={x:0,z:3}
  const pitch=new T.Quaternion(),axis=new T.Vector3(1,0,0),parent=new T.Quaternion()
  function move({clock,action,elapsed,duration,distance,mix,response,event}){
    // The ensemble IK works in metres around the origin. Isolate its world
    // queries from the map transform until the local pose is complete.
    local.matrixWorldAutoUpdate=false
    local.matrixWorld.identity()
    const phase=(distance/1.29)%1
    const swing=[phase,(phase+.5)%1].map(u=>{
      const t=clamp(u*2-1,0,1)
      return {x:0,y:mix*.096*Math.sin(Math.PI*t)**2,z:mix*1.29*(u<.5?.25-u:.5*ease(t)-.25)}
    })
    const pos={x:0,z:0,yaw:0,step:mix?{swing,phase,forward:mix}:null}
    const beat={...cue,action:action==='cast'?'skill':response?'guard':'listen'}
    const release=clamp(event.release??duration*.38,.02,duration-.02)
    const t=action==='cast'?(elapsed<release?.55*elapsed/release:.55+.91*(elapsed-release)/(duration-release))
      :elapsed/duration*1.46
    actor.pose(take,clock*30,0,pos,partner,actor.eyeHeight,beat,t,1.46)
    if(response){
      const spine=actor.bones.spine03
      spine.parent.getWorldQuaternion(parent)
      pitch.setFromAxisAngle(axis,-response.leanBack*.82).multiply(parent)
      spine.quaternion.premultiply(parent.invert().multiply(pitch))
    }
    local.matrixWorldAutoUpdate=true
    local.updateWorldMatrix(true,true)
  }
  const unit=performer(T,scene,person.name||'旅人',local,move,()=>releaseModel(local))
  unit.point=anchor=>{
    if(anchor==='center')return unit.point('left').lerp(unit.point('right'),.5)
    if(anchor==='feet')return unit.root.getWorldPosition(new T.Vector3())
    if(anchor==='chest')return actor.bones.spine01.getWorldPosition(new T.Vector3())
    const side=anchor==='left'?'L':'R'
    return actor.bones['wrist'+side].getWorldPosition(new T.Vector3())
      .lerp(actor.bones['finger3-1'+side].getWorldPosition(new T.Vector3()),.8)
  }
  return unit
}

/** Root origin at the feet, metres, +Z forward. The optional third update
 * argument carries elapsed/duration/release in seconds and a skill action. */
export async function actors(THREE,scene,npcBytes,skillBytes){
  const npc=read(npcBytes),skill=read(skillBytes)
  const pair=await Promise.allSettled([player(THREE,scene,skill,npc.cast?.[0]?.name),companion(THREE,scene,npc)])
  const failure=pair.find(p=>p.status==='rejected')
  if(failure){
    for(const p of pair)if(p.status==='fulfilled')p.value.dispose()
    throw failure.reason
  }
  return pair.map(p=>p.value)
}
