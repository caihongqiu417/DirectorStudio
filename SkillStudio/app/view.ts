import {createStage} from '../contrib/stageart/index.js'
import {ArtLayers,type ArtLayer} from '../contrib/fxlab/index.js'
import {Aura,type AuraLayer} from './aura.js'
import {StrikeFx,type StrikeLayer} from './strikeFx.js'
import {overlapPose} from './chainPose.js'
import {nearestOpponent} from '../sdk/combat.js'
import {gestureTime,leadTime,planSteps} from '../sdk/performance.js'
import {sampleLift} from '../sdk/movement.js'
import {sampleHitResponse} from '../motion/response.js'
import {ContactFx,type ContactLayer} from './contactFx.js'
import {facingYaw,facingDuration} from '../sdk/facing.js'
import {Windup} from './range.js'
import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js'
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js'
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js'
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js'
import {loadActor,type Actor,type Pose} from '../motion/index.js'
import {Effects,EffectLights} from '../vfx/index.js'
import type {Runtime} from '../sdk/runtime.js'
import type {Frame,Point,Skill,Entity} from '../sdk/model.js'
import {sampleCamera} from '../sdk/camera.js'
import {sampleTurn} from '../sdk/turn.js'
import {pt,timeline,actionDuration,type Character,type Project,type Part} from '../sdk/document.js'
import {motionIn} from './attachments.js'
import {buildSequence,type Sequence,type Layer} from '../sdk/kit.js'
import {landscape} from './landscape.js'
import {grove} from './grove.js'
import {HeldProps} from './props.js'
import {Patterns} from './patterns.js'
import {isLocalPattern} from '../sdk/document.js'

export type Camera='wide'|'top'|'back'|'near'|'film'
export interface ViewInput {
  project:Project; skill?:Skill; time:number; camera:Camera; showFx:boolean
  highlight?:number; drawPath:boolean; high:boolean; offset:number
}
interface Hooks {
  pick:(type:Part|'actor',id?:number,skill?:string,time?:number)=>void
  move:(id:number,p:Character['pos'])=>void
  curve:(bend:number,lift:number)=>void
  error:(message:string)=>void
  loaded:()=>void
  measured:(s:Skill,p:Project,last:number,span:number)=>void
  linked:(names:string[],reason:string)=>void
}
const vec=(p:Point)=>new T.Vector3(p.x,p.y,p.z)
const plane=new T.Plane(new T.Vector3(0,1,0),0)
const clamp=T.MathUtils.clamp
const blank=():Frame=>({shots:[],contacts:[],statuses:[]})
function circle(color:number,inner:number,outer:number){
  const ring=new T.Mesh(new T.RingGeometry(inner,outer,64),
    new T.MeshBasicMaterial({color,transparent:true,opacity:.77,depthWrite:false,side:T.DoubleSide}))
  ring.rotation.x=-Math.PI/2;return ring
}
interface Instance {actor:Actor;ring:ReturnType<typeof circle>;rig:string}
export class View {
  scene=new T.Scene()
  private held=new HeldProps(this.scene)
  private patterns=new Patterns(this.scene)
  private art=new ArtLayers(this.scene)
  private aura=new Aura(this.scene)
  private strikes=new StrikeFx(this.scene)
  private contactFx=new ContactFx()
  private windup=new Windup(this.scene)
  private artistic=!new URLSearchParams(location.search).has('classicFx')
  camera=new T.PerspectiveCamera(34,1,.05,170)
  renderer:T.WebGLRenderer
  orbit:OrbitControls
  composer:EffectComposer
  bloom:UnrealBloomPass
  actors=new Map<number,Instance>()
  private pending=new Map<number,string>()
  private env?:ReturnType<typeof landscape>
  private envType=''
  private disposed=false
  private dirty=true
  private lastCamera?:Camera
  private size:ResizeObserver
  private state?:ViewInput
  private aim=circle(0xffcf81,.45,.48)
  private effects=new Effects()
  private effectLights=new EffectLights()
  private chainFx:Effects[]=[]
  private chain?:Sequence
  private steps?:ReturnType<typeof planSteps>
  private binding?:Project
  private chainId=''
  layers:Layer[]=[]
  private picker=new T.Raycaster()
  private drag?:{x:number;y:number;id?:number;diff?:T.Vector3}
  private origin=new T.Vector3()
  private origins:T.Vector3[]=[]
  private baseCamera=new T.Vector3()
  private cached=''
  private planKey=''
  private facing?:{skill:Skill;project:Project;pos:Project['aim']}
  private line=new T.Line(new T.BufferGeometry(),new T.LineDashedMaterial({color:0xffe5b0,dashSize:.15,gapSize:.09,transparent:true,opacity:.9}))
  private handle=new T.Mesh(new T.OctahedronGeometry(.14),new T.MeshBasicMaterial({color:0xffe4a7,depthTest:false}))
  frame=blank()
  constructor(readonly canvas:HTMLCanvasElement,readonly runtime:Runtime,readonly hooks:Hooks){
    this.renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:true})
    const r=this.renderer
    r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.13
    r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap
    this.orbit=new OrbitControls(this.camera,canvas)
    this.orbit.maxPolarAngle=Math.PI*.493
    this.orbit.minDistance=2;this.orbit.maxDistance=40
    this.orbit.mouseButtons={LEFT:null,MIDDLE:T.MOUSE.PAN,RIGHT:T.MOUSE.ROTATE}
    this.orbit.addEventListener('change',this.requestDraw)
    // OutputPass performs the display transform. The intermediate target needs its
    // own MSAA, as canvas antialiasing only covers direct-to-screen rendering.
    this.composer=new EffectComposer(r,new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,samples:4}))
    this.composer.addPass(new RenderPass(this.scene,this.camera))
    this.bloom=new UnrealBloomPass(new T.Vector2(800,500),.34,.52,1.02)
    this.composer.addPass(this.bloom);this.composer.addPass(new OutputPass())
    this.scene.add(this.effects.root,this.aim,this.line,this.handle,this.effectLights.root,this.contactFx.root)
    this.handle.renderOrder=9999;this.line.frustumCulled=false
    this.size=new ResizeObserver(()=>this.resize())
    this.size.observe(canvas);this.resize()
    canvas.addEventListener('pointerdown',this.down);canvas.addEventListener('pointermove',this.move)
    canvas.addEventListener('pointerup',this.up);canvas.addEventListener('pointercancel',this.cancel)
    canvas.addEventListener('contextmenu',this.prevent)
  }
  requestDraw=()=>{this.dirty=true}
  prevent=(e:Event)=>e.preventDefault()
  private resize(){
    const w=Math.max(this.canvas.clientWidth,1),h=Math.max(this.canvas.clientHeight,1)
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.5))
    this.renderer.setSize(w,h,false)
    this.composer.setPixelRatio(this.renderer.getPixelRatio());this.composer.setSize(w,h)
    this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.lastCamera=undefined;this.requestDraw()
    // Resizing clears the WebGL drawing buffer. Repaint before the browser
    // composites the resized canvas, even while preview playback is paused.
    if(this.state&&!this.disposed)this.draw(this.state,true)
  }
  private pointAt(e:PointerEvent){
    const rect=this.canvas.getBoundingClientRect()
    this.picker.setFromCamera(new T.Vector2(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height),this.camera)
    return this.picker.ray.intersectPlane(plane,new T.Vector3())
  }
  private down=(e:PointerEvent)=>{
    if(e.button!==0||!this.state)return
    const hit=this.pointAt(e)
    let id:number|undefined
    if(!this.state.drawPath){
      const roots=[...this.actors.values()].map(i=>i.actor.root)
      let obj:T.Object3D|undefined=this.picker.intersectObjects(roots,true)[0]?.object
      while(obj&&obj.userData.entity==null)obj=obj.parent??undefined
      id=obj?.userData.entity
    }
    this.canvas.setPointerCapture(e.pointerId)
    const pos=this.state.project.actors.find(a=>a.id===id)?.pos
    this.drag={x:e.clientX,y:e.clientY,id,diff:hit&&pos?vec(pos).sub(hit):undefined}
  }
  private cancel=()=>{this.drag=undefined}
  private move=(e:PointerEvent)=>{
    if(!this.drag||!this.state||!e.buttons)return
    const {x,y,id}=this.drag
    if(Math.hypot(e.clientX-x,e.clientY-y)<4)return
    const p=this.pointAt(e)
    if(!p)return
    if(this.state.drawPath&&this.state.skill){
      const {mid,side}=this.guide(this.state.project,this.state.skill)
      const vertical=plane.clone().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new T.Vector3()),mid)
      const cursor=this.picker.ray.intersectPlane(vertical,new T.Vector3())
      if(!cursor)return
      const v=cursor.sub(mid)
      this.hooks.curve(Math.round(20*clamp(v.dot(side),-4,4))/20,Math.round(20*clamp(v.y,0,5))/20)
    }else if(id!=null){
      if(this.drag.diff)p.add(this.drag.diff)
      const s=Math.min(1,8/Math.max(p.length(),.01))
      this.hooks.move(id,pt(Math.round(p.x*s*20)/20,Math.round(p.z*s*20)/20))
    }
  }
  private up=(e:PointerEvent)=>{
    const drag=this.drag;this.drag=undefined
    if(!drag||!this.state||Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>5)return
    const p=this.pointAt(e)
    if(drag.id!=null){this.hooks.pick('actor',drag.id);return}
    const roots=[this.effects,...this.chainFx].filter(fx=>fx.root.visible)
    if(roots.length){
      const hit=this.picker.intersectObjects(roots.flatMap(f=>f.root.children.filter(o=>o.visible)),true).find(h=>h.object.userData.part)
      if(hit){
        const part=hit.object.userData.part
        const index=this.chainFx.findIndex(f=>f.root===hit.object.parent)
        const layer=this.layers[index]
        this.hooks.pick(part==='charge'?'action':part,undefined,layer?.cast.skill.id,layer?.time)
        return
      }
    }
    if(p&&p.length()<8.7)this.hooks.move(0,pt(p.x,p.z))
  }
  private release(a:Instance){
    this.scene.remove(a.actor.root,a.ring);a.actor.dispose();a.ring.geometry.dispose();a.ring.material.dispose()
  }
  private ensure(project:Project){
    for(const [id,a] of this.actors)if(!project.actors.some(e=>e.id===id&&e.rig===a.rig)){
      this.release(a);this.actors.delete(id)
    }
    for(const entity of project.actors){
      const {id,rig}=entity
      if(this.actors.has(id)||this.pending.get(id)===rig)continue
      this.pending.set(id,rig)
      loadActor(rig).then(actor=>{
        if(this.disposed||this.pending.get(id)!==rig||!this.state?.project.actors.some(e=>e.id===id&&e.rig===rig)){
          actor.dispose();if(this.pending.get(id)===rig)this.pending.delete(id);return
        }
        this.pending.delete(id)
        actor.root.userData.entity=id
        actor.root.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true}})
        const ring=circle(0xffffff,.49,.505)
        this.actors.set(id,{actor,ring,rig});this.scene.add(actor.root,ring)
        this.cached='';this.requestDraw()
      }).catch(e=>this.hooks.error(e.message))
    }
  }
  private guide(p:Project,s:Skill){
    const t=this.frame.shots[0]?.target
    const target=s.target==='ground'?undefined:p.actors.find(a=>a.id===t)??p.actors[1]
    const end=target?vec(target.pos).add(new T.Vector3(0,target.height*.55,0)):vec(p.aim)
    const side=new T.Vector3(0,1,0).cross(vec(end).sub(this.origin)).normalize()
    return {end,mid:vec(this.origin).lerp(end,.5),side}
  }
  private guideLine(p:Project,s:Skill){
    const {end,mid,side}=this.guide(p,s)
    const offset=side.multiplyScalar(s.bend);offset.y+=s.lift
    const curve=new T.QuadraticBezierCurve3(this.origin,mid.clone().addScaledVector(offset,2),end)
    this.line.geometry.setFromPoints(curve.getPoints(48));this.line.computeLineDistances()
    this.handle.position.copy(mid).add(offset)
  }
  private frameView(mode:Camera,p:Project,s?:Skill){
    const near=mode==='near',top=mode==='top'
    const center=near?vec(p.actors[0].pos):new T.Vector3()
    center.y=near?1.1:.93
    const pos=near?new T.Vector3(3.1,1.35,3.35):top?new T.Vector3(0,13.7,4.1):
      mode==='back'?new T.Vector3(-1,3.75,-10.7):new T.Vector3(1,3.75,10.7)
    pos.multiplyScalar(near||top?Math.max(1,1.69/this.camera.aspect):Math.max(.74,1.63/this.camera.aspect))
    // 演出镜头把法阵外缘和人物头顶一起纳入取景。玩家记录的机位单独插值。
    if(mode==='film'&&s?.pattern==='field'&&!s.cameraKeys?.length){
      const origin=vec(s.zone??p.actors[0].pos)
      const bounds=new T.Box3()
      const samples=p.actors.flatMap(a=>[vec(a.pos),vec(a.pos).add(new T.Vector3(0,a.height+.24,0))])
      for(let i=0;i<32;i++){
        const theta=i*Math.PI/16
        samples.push(new T.Vector3(Math.cos(theta),0,Math.sin(theta)).multiplyScalar(s.area*1.04).add(origin))
      }
      bounds.setFromPoints(samples).getCenter(center)
      const eye=pos.clone().normalize(),right=new T.Vector3(eye.z,0,-eye.x).normalize()
      const up=eye.clone().cross(right)
      const half=Math.tan(T.MathUtils.degToRad(this.camera.fov*.5))
      let distance=pos.length()
      for(const point of samples){
        const v=point.sub(center)
        const lateral=Math.abs(v.dot(right))/(this.camera.aspect*.9)
        const vertical=Math.abs(v.dot(up))/.82
        distance=Math.max(distance,v.dot(eye)+Math.max(lateral,vertical)/half)
      }
      pos.setLength(distance/(s.camera==='push'?.75:1))
    }
    this.camera.position.copy(center).add(pos)
    this.baseCamera.copy(this.camera.position)
    this.orbit.target.copy(center);this.orbit.update();this.lastCamera=mode
  }
  reset(){this.lastCamera=undefined;this.requestDraw()}
  sketchContext(){
    const {project:p,skill,time}=this.state!
    const actor=this.actors.get(p.actors[0].id)?.actor
    const project=(point:T.Vector3)=>{
      const screen=point.clone().project(this.camera)
      return {x:(screen.x+1)*.5,y:(1-screen.y)*.5}
    }
    return {time,caster:project(actor?.point('chest')??vec(p.actors[0].pos)),
      tip:actor&&skill?.prop&&skill.prop!=='none'?project(this.held.point(actor,skill,time)):undefined,
      ground:(point:{x:number,y:number})=>{
        const ray=new T.Raycaster()
        ray.setFromCamera(new T.Vector2(point.x*2-1,1-point.y*2),this.camera)
        const at=ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),new T.Vector3())
        return at?{x:at.x,y:0,z:at.z}:null
      }}
  }
  get sequence(){return this.chain}
  // 审片接口。这里读取的是完成混合和蒙皮的当前帧，和技能扇区命中分开记录。
  performanceAt(target?:number){
    const rig=this.actors.get(this.state!.project.actors[0].id)!.actor
    const tip=this.held.root.localToWorld(new T.Vector3(0,.92,0))
    const other=target?this.actors.get(target)?.actor:undefined
    let nearest=Infinity
    if(other){
      const point=new T.Vector3(),triangle=new T.Triangle()
      other.root.traverseVisible(mesh=>{
        if(!(mesh instanceof T.SkinnedMesh))return
        const geo=mesh.geometry,indices=geo.index
        const vertex=(i:number,v:T.Vector3)=>mesh.getVertexPosition(indices?indices.getX(i):i,v).applyMatrix4(mesh.matrixWorld)
        for(let i=0;i<(indices?.count??geo.attributes.position.count);i+=3){
          vertex(i,triangle.a);vertex(i+1,triangle.b);vertex(i+2,triangle.c)
          triangle.closestPointToPoint(tip,point)
          nearest=Math.min(nearest,tip.distanceTo(point))
        }
      })
    }
    const joint=(name:string)=>rig.root.getObjectByName(name)?.getWorldPosition(new T.Vector3())
    return {hand:rig.point('right'),tip,foot:rig.root.position.clone(),surface:other?nearest:undefined,
      hip:joint('pelvis'),ankleL:joint('foot_l'),ankleR:joint('foot_r'),chest:rig.point('chest')}
  }
  private turn(actor:Actor,s:Skill,t:number){
    if(!s.spin||t<s.release)return
    actor.root.rotation.y+=sampleTurn(s,t).angle
    actor.root.updateMatrixWorld(true)
  }
  captureCamera(at:number){
    const point=({x,y,z}:T.Vector3)=>({x,y,z})
    return {at,eye:point(this.camera.position),focus:point(this.orbit.target)}
  }
  private posture(p:Project,s:Skill,t:number):Pose{
    const clip=s.animation&&motionIn(p,s.animation.source)?.clips[s.animation.index]
    if(s.animation&&!clip)throw Error('动作尚未就绪')
    const pivot=s.spin&&s.action==='sweep'&&!s.animation?sampleTurn(s,t):undefined
    return {time:pivot?.poseTime??t,pivot,melee:s.melee,amplitude:s.expression?.amplitude,weight:s.expression?.weight,duration:s.release+s.recovery,action:s.action,hand:s.hand,release:s.release,power:s.power,
      channel:{count:s.count,interval:s.interval},motion:s.animation&&clip?{...s.animation,clip}:undefined}
  }
  private combined(p:Project,s:Skill,t:number,actor:Actor){
    if(!this.chain||this.binding!==p||this.chainId!==s.id){
      const initialHeading=actor.root.rotation.y
      this.chain=buildSequence(this.runtime,p.skills,s.id,p.actors,(q,start,actors,passive)=>{
        actor.root.position.copy(vec(actors[0].pos))
        const movement=p.graph?.behaviors?.[q.id]
        if(movement)return {origins:[],aim:movement.kind==='dash'&&movement.travel==='through'?nearestOpponent(actors)?.pos??p.aim:p.aim}
        const aim=q.melee?nearestOpponent(actors)?.pos??p.aim:p.aim
        actor.root.rotation.y=q.melee?Math.atan2(aim.x-actors[0].pos.x,aim.z-actors[0].pos.z):initialHeading
        const origins=Array.from({length:q.count},(_,i)=>{
          const time=q.release+q.interval*i
          actor.sample(this.posture(p,passive?s:q,passive?start+time:time))
          return this.held.point(actor,q,time)
        })
        return {origins,aim}
      },p.graph?.edges,p.graph?.behaviors)
      this.steps=planSteps(this.chain.casts,p.fps)
      actor.root.rotation.y=initialHeading
      this.binding=p;this.chainId=s.id;this.planKey='';this.cached=''
      this.hooks.measured(s,p,this.chain.last,this.chain.span)
      this.hooks.linked(this.chain.casts.map(c=>c.skill.name),this.chain.reason)
    }
    const sequence=this.chain.sample(t)
    const first=sequence.motion[0]
    actor.root.position.copy(vec(first.pos))
    const body=sequence.actor
    let blend:{skill:Skill,time:number,weight:number}|undefined
    const speed=Math.hypot(first.velocity.x,first.velocity.z)
    const travel=sequence.layers.findLast(l=>l.cast.behavior&&l.cast.targets?.includes(p.actors[0].id)&&['dash','return','blink'].includes(l.cast.behavior.kind))
    const cross=travel?.cast.behavior?.kind==='dash'&&travel.cast.behavior.travel?travel.cast:undefined
    const heading=cross&&(!body||body.start<cross.start)?cross:body?.skill.melee?body:travel?.cast
    if(heading&&(cross||this.chain.casts.some(c=>c.skill.melee))){
      const origin=heading.actors[0].pos,aim=heading.aim
      actor.root.rotation.y=Math.atan2(aim.x-origin.x,aim.z-origin.z)
    }
    const traverse=this.chain.casts.findLast(c=>c.start<=t&&c.behavior&&['dash','return','blink'].includes(c.behavior.kind)&&c.targets?.includes(p.actors[0].id))
    if(traverse?.behavior?.kind==='dash'&&traverse.behavior.travel){
      const base=traverse.actors[0].pos
      const yaw=Math.atan2(traverse.aim.x-base.x,traverse.aim.z-base.z)
      const next=this.chain.casts.find(c=>c.start>=traverse.start&&!c.passive)
      const landing=next?.actors[0].pos??traverse.aim
      const face=next?.skill.melee?next.aim:!next?nearestOpponent([{...traverse.actors[0],pos:landing},...traverse.actors.slice(1)])?.pos:undefined
      if(face&&(!body||!next||body.start<=next.start)){
        const endYaw=Math.atan2(face.x-landing.x,face.z-landing.z)
        const begin=traverse.start+traverse.behavior.duration*.1
        const settle=traverse.start+traverse.behavior.duration+.05
        const deadline=next?Math.min(settle,next.start+next.skill.release*.7):settle
        const duration=Math.min(facingDuration(yaw,endYaw),Math.max(.01,deadline-begin))
        actor.root.rotation.y=facingYaw(yaw,endYaw,t-begin,duration)
      }else if(!body||body.start<traverse.start)actor.root.rotation.y=yaw
    }
    const next=this.chain.casts.find(c=>!c.passive&&c.start>t)
    const lead=leadTime(traverse,next)
    const preparing=next&&lead>0&&next.start-t<lead
    const bodyTime=body?gestureTime(body,t,p.fps,leadTime(traverse,body)):0
    const footwork=this.steps?.(t)
    let held=body?.skill,heldTime=bodyTime
    if(body&&(!travel||t<body.start+actionDuration(body.skill))&&!(cross&&cross.start>body.start)){
      const elapsed=t-body.start,to=this.posture(p,body.skill,bodyTime)
      to.footwork=footwork
      const prior=this.chain.casts.findLast(c=>!c.passive&&c.index<body.index)
      const fade=Math.min(.19,body.skill.release*.7)
      if(prior&&(body.skill.melee||prior.skill.melee)&&elapsed<fade&&prior.start+actionDuration(prior.skill)>body.start+1e-7){
        const from=this.posture(p,prior.skill,gestureTime(prior,body.start+elapsed*.65,p.fps,leadTime(traverse,prior)))
        from.footwork=footwork
        blend={skill:prior.skill,time:from.time,weight:1-T.MathUtils.smoothstep(elapsed,0,fade)}
        overlapPose(actor,from,to,elapsed/fade)
      }else if(travel?.cast.behavior?.kind==='dash'&&travel.time<travel.cast.behavior.duration){
        // During an overlapping dash the travelling pose supplies the stride.
        // Return full control to the gesture at the authored socket time.
        const length=travel.cast.behavior.duration
        const margin=Math.min(.12,length*.4)
        const edge=Math.min(travel.time,length-travel.time,Math.abs(bodyTime-body.skill.release))
        const walk:Pose={action:'move',hand:to.hand,time:travel.time,duration:length,release:length*.5,
          power:1,speed:travel.cast.behavior.distance/length,distance:first.distance}
        overlapPose(actor,to,walk,Math.max(0,Math.min(.68,edge/margin*.68)))
        actor.reground?.()
      }else actor.sample(to)
    }
    else {
      const walk:Pose={action:speed>.03?'move':'idle',hand:'right',time:t,duration:1,release:.5,power:1,speed,distance:first.distance}
      if(traverse?.behavior?.kind==='dash'){
        const length=traverse.behavior.duration,at=t-traverse.start
        if(at>=0&&at<=length){
          walk.travelMix=T.MathUtils.smoothstep(Math.min(at,length-at),0,Math.min(.112,length*.38))
          walk.distance=at*5
          walk.speed=5
        }
      }
      if(preparing){
        held=next.skill
        heldTime=gestureTime(next,t,p.fps,lead)
        overlapPose(actor,walk,{...this.posture(p,held,heldTime),footwork},1-(next.start-t)/lead)
        actor.reground?.()
      }else actor.sample(walk)
    }
    if(body)this.turn(actor,body.skill,t-body.start)
    this.held.update(actor,held??this.chain.casts.find(c=>!c.behavior)?.skill,heldTime,blend)
    this.layers=sequence.layers
    this.origin.copy(vec(body?.origins[0]??first.pos))
    const motion=sequence.motion
    return {shots:sequence.layers.flatMap(l=>l.frame.shots),contacts:sequence.contacts,statuses:sequence.statuses,motion}
  }
  draw(next:ViewInput,force=false){
    const {project:p,skill:s,time:t,camera,showFx,high,drawPath}=next
    const before=this.state;this.state=next
    if(!force&&!this.dirty&&before&&Object.entries(next).every(([k,v])=>v===before[k as keyof ViewInput]))return this.frame
    this.dirty=false
    const width=this.canvas.clientWidth,height=this.canvas.clientHeight
    if(width&&height){
      const x=next.offset*Math.min(148,width*.123)
      this.camera.setViewOffset(width,height,x,height*.051,width,height)
    }
    if(this.envType!==p.scene){
      this.env?.dispose();this.env=p.scene==='court'?createStage(this.scene):p.scene==='grove'?grove(this.scene):landscape(this.scene,p.scene==='mist');this.envType=p.scene
    }
    this.env!.sample(t);this.ensure(p)
    if(this.lastCamera!==camera||camera==='film'&&(before?.skill!==s||before?.project!==p))this.frameView(camera,p,s)
    const ready=this.actors.size===p.actors.length
    const first=p.actors[0],actor=this.actors.get(first.id)?.actor
    const aim=vec(p.aim)
    this.aim.visible=s?.target==='ground'
    this.aim.position.copy(aim);this.aim.position.y+=.014
    this.aim.scale.setScalar(Math.max(.5,s?.area??0)/.48)
    let face=p.aim
    if(s&&this.facing?.project===p&&this.facing.skill===s)face=this.facing.pos
    else if(s&&s.target!=='ground'&&s.target!=='self'){
      const start={...first.pos,y:first.pos.y+first.height*.55}
      const atRelease=this.runtime.sample(s,p.actors,s.release,start,p.aim)
      const id=atRelease.shots.find(x=>x.id===0)?.target??atRelease.contacts.find(x=>x.shot===0&&!x.secondary)?.target
      face=p.actors.find(a=>a.id===id)?.pos??p.aim
      this.facing={skill:s,project:p,pos:face}
    }
    this.frame=blank()
    this.layers=[]
    const linked=s&&(!!s.melee||!!p.soundtrack||(p.graph?!!p.graph.behaviors?.[s.id]||p.graph.edges.some(e=>e.from===s.id):!!s.link))
    if(this.chain&&!linked){this.chain=undefined;this.hooks.linked([],'')}
    if(actor){
      actor.root.position.copy(vec(first.pos))
      actor.root.rotation.y=Math.atan2((face??p.aim).x-first.pos.x,(face??p.aim).z-first.pos.z)
      if(s&&linked)this.frame=this.combined(p,s,t,actor)
      else if(s){
        const pose=this.posture(p,s,t)
        const key=JSON.stringify([s.animation,s.action,s.hand,s.prop,s.release,s.recovery,s.power,s.count,s.interval,first,face??p.aim])
        if(this.cached!==key){
          this.origins=Array.from({length:s.count},(_,i)=>{
            actor.sample({...pose,time:s.release+s.interval*i})
            return this.held.point(actor,s,s.release+s.interval*i)
          })
          this.origin.copy(this.origins[0]);this.cached=key
        }
        const plan=JSON.stringify([this.origins,p.actors,p.aim,s])
        if(this.planKey!==plan||before?.skill!==s||before?.project!==p){
          this.planKey=plan
          const estimate=timeline(s,p.actors,p.aim,this.origin)
          if(!isLocalPattern(s))estimate.span+=Math.max(...this.origins.map(o=>o.distanceTo(this.origin)))*(s.path==='return'?2:1)/s.speed
          const future=this.runtime.sample(s,p.actors,estimate.span,this.origin,p.aim,this.origins)
          const contacts=future.contacts.filter(c=>!c.secondary)
          const last=Math.max(0,...contacts.map(c=>c.time))
          const allArrived=new Set(contacts.map(c=>c.shot)).size===s.count
          const span=!isLocalPattern(s)&&allArrived&&s.path!=='return'&&s.path!=='orbit'?
            Math.max(actionDuration(s),last+Math.max(1.1,s.trail,s.effect==='none'?0:s.duration))+.35:estimate.span
          this.hooks.measured(s,p,last,Math.ceil(span*10)/10)
        }
        actor.sample(pose);this.turn(actor,s,t)
        this.frame=this.runtime.sample(s,p.actors,t,this.origin,p.aim,this.origins)
      }else actor.sample({action:'idle',duration:1,time:0,release:.5,hand:'right',power:1})
    }
    if(!actor||!linked)this.held.update(actor,s,t)
    const entities:Entity[]=p.actors.map((a,i)=>{
      const item=this.actors.get(a.id)
      if(!item)return a
      const {actor,ring}=item
      const selected=next.highlight===a.id
      ring.material.color.set(selected?0xffe4a7:a.team===first.team?0x63dfd7:0xf39e91)
      ring.material.opacity=selected?.98:.58
      ring.scale.setScalar(selected?1.22:1)
      if(i){
        const hit=this.frame.contacts.findLast(h=>h.target===a.id&&!h.immune)
        const control=this.frame.statuses.find(h=>h.target===a.id&&h.active)
        const dt=t-(s?.release??0)
        const motion=this.frame.motion?.find(m=>m.target===a.id)
        const velocity=motion?.velocity??a.velocity
        const speed=Math.hypot(velocity.x,velocity.z)
        const pos=motion?vec(motion.pos):vec(a.pos).addScaledVector(vec(a.velocity),dt)
        actor.root.position.copy(pos)
        const caster=this.frame.motion?.[0].pos??first.pos
        actor.root.rotation.y=a.velocity.x||a.velocity.z?Math.atan2(a.velocity.x,a.velocity.z):Math.atan2(caster.x-pos.x,caster.z-pos.z)
        const {offsetY,pose:launch}=sampleLift(this.chain?.casts??[],a.id,t,p.fps)
        actor.root.position.y+=offsetY
        const base={hand:'right' as const,release:.18,power:1,showFx,launch}
        const source=hit&&this.chain?.casts[Math.floor(hit.shot/32)]?.skill||s
        const since=hit?t-(source?.melee?Math.ceil(hit.time*p.fps-1e-8)/p.fps:hit.time):null
        const response=sampleHitResponse(since,{...source?.expression,profile:(source?.power??1)>1.1?'heavy':'basic',
          side:source?.hand==='left'?-1:source?.hand==='center'?0:1})
        if(control?.effect==='freeze')actor.sample({...base,action:'frozen',duration:control.end-control.start,time:t-control.start})
        else if(response&&a.team!==first.team)actor.sample({...base,action:'hit',duration:response.duration,time:response.poseTime,response})
        else actor.sample({...base,action:speed?'move':'idle',speed,distance:motion?.distance,duration:1,time:t})
      }
      ring.position.copy(actor.root.position);ring.position.y+=.012
      return {...a,pos:actor.root.position}
    })
    const art:ArtLayer[]=[],aura:AuraLayer[]=[],strikes:StrikeLayer[]=[],contacts:ContactLayer[]=[]
    this.windup.update()
    this.effects.root.visible=false
    const patterns:Parameters<Patterns['update']>[0]=[]
    for(const fx of this.chainFx)fx.root.visible=false
    if(s&&actor&&ready&&showFx){
      const render=(skill:Skill,time:number,frame:Frame,origin:Point,aim:Point,center:Point,i:number)=>{
        if(frame.contacts.length)contacts.push({skill,time,center,contacts:frame.contacts,
          floorAt:h=>p.actors.find(a=>a.id===h.target)?.pos.y??center.y})
        if(skill.pattern==='field'&&skill.zone)center=skill.zone
        if(skill.showRange&&time<skill.release+.09)this.windup.update(skill,time,center)
        const direction=(['mage','knight','rogue'].includes(first.rig)?-1:1)*(skill.hand==='left'?-1:1)
        const yaw=Math.atan2(aim.x-center.x,aim.z-center.z)
        if(skill.melee){strikes.push({skill,time,center,yaw,contacts:frame.contacts});return}
        const hand=this.held.point(actor,skill,time)
        if(isLocalPattern(skill)||this.artistic&&!!skill.prop&&skill.prop!=='none'){
          const info={skill,time,center,yaw,hand,direction}
          if(this.artistic&&skill.expression?.shade!=='ink'){art.push({...info,frame:{...frame,motion:this.frame.motion},aim});return}
          patterns.push(info)
        }
        let fx=i<0?this.effects:this.chainFx[i]
        while(!fx){const spare=new Effects();spare.root.visible=false;this.scene.add(spare.root);this.chainFx.push(spare);fx=this.chainFx[i]}
        fx.root.visible=true
        fx.sample(skill,frame,entities,time,time<skill.release?hand:origin,aim)
      }
      if(linked){
        let index=0
        for(const {cast,time,frame} of this.layers){
          if(cast.behavior){
            const {kind,duration}=cast.behavior
            const adjacent=this.chain?.casts.find(c=>!c.behavior&&p.graph?.edges.some(e=>
              (e.from===c.skill.id&&e.to===cast.skill.id)||(e.to===c.skill.id&&e.from===cast.skill.id)))
            if(kind!=='delay')for(const id of cast.targets??[]){
              const a=entities.find(q=>q.id===id)!,start=cast.actors.find(q=>q.id===id)!.pos
              aura.push({kind,duration,time,start,pos:a.pos,height:a.height,color:cast.skill.color,accent:cast.skill.accent,
                expression:cast.skill.expression??adjacent?.skill.expression,
                travel:cast.behavior.kind==='dash'?cast.behavior.travel:undefined})
            }
          }else render(cast.skill,time,frame,cast.origins[0],cast.aim,cast.actors[0].pos,index++)
        }
      }else render(s,t,this.frame,this.origin,p.aim,first.pos,-1)
    }
    this.patterns.update(patterns)
    this.art.update(art);this.aura.update(aura);this.strikes.update(strikes);this.contactFx.update(contacts)
    this.effectLights.sample(this.effects,this.chainFx)
    this.line.visible=this.handle.visible=!!s&&drawPath
    if(s&&drawPath)this.guideLine(p,s)
    const activeShot=camera==='film'?this.chain?.casts.findLast(c=>!c.passive&&t>=c.start&&t<c.start+actionDuration(c.skill)):undefined
    const lens=activeShot?.skill??s
    const localTime=t-(activeShot?.start??0)
    const key=camera==='film'&&lens?.cameraKeys?.length?sampleCamera(lens.cameraKeys,localTime):undefined
    if(key){
      this.camera.position.copy(vec(key.eye))
      this.orbit.target.copy(vec(key.focus))
      this.camera.lookAt(this.orbit.target)
    }else if(camera==='film'&&lens){
      const paired=this.chain?.casts.some(c=>c.skill.melee)
      if(paired){
        const from=entities[0],to=nearestOpponent(entities)??entities[1]
        const center=vec(from.pos),gap=to?Math.hypot(to.pos.x-from.pos.x,to.pos.z-from.pos.z):2
        if(to)center.lerp(vec(to.pos),.5)
        center.y=1.04+(to?.pos.y??0)*.18
        this.orbit.target.copy(center)
        const distance=Math.max(6.4,(gap+3.7)/(.58*this.camera.aspect))
        this.camera.position.copy(center).addScaledVector(new T.Vector3(.19,.32,1).normalize(),distance)
      }else this.camera.position.copy(this.baseCamera)
      if(lens.camera==='push'){
        const scale=paired?.14:.25
        this.camera.position.lerp(this.orbit.target,scale*T.MathUtils.smoothstep(localTime,0,lens.release+.65))
      }
      if(lens.camera==='shake'){
        const hit=this.frame.contacts.findLast(h=>!h.immune&&h.target>0&&(!activeShot||Math.floor(h.shot/32)===activeShot.index))
        const dt=hit?t-hit.time:Infinity
        if(dt>=0&&dt<.6)this.camera.position.y+=Math.sin(dt*66)*Math.exp(-dt*8)*.16
      }
      this.camera.lookAt(this.orbit.target)
    }
    if(high)this.composer.render(0)
    else this.renderer.render(this.scene,this.camera)
    if(ready)this.hooks.loaded()
    return this.frame
  }
  dispose(){
    this.disposed=true;this.size.disconnect();this.orbit.dispose()
    this.canvas.removeEventListener('pointerdown',this.down);this.canvas.removeEventListener('pointermove',this.move)
    this.canvas.removeEventListener('pointerup',this.up);this.canvas.removeEventListener('pointercancel',this.cancel)
    this.canvas.removeEventListener('contextmenu',this.prevent)
    this.env?.dispose();this.effects.dispose();this.effectLights.dispose()
    this.held.dispose();this.patterns.dispose();this.art.dispose();this.aura.dispose();this.windup.dispose();this.strikes.dispose();this.contactFx.dispose()
    for(const fx of this.chainFx)fx.dispose()
    for(const a of this.actors.values())this.release(a)
    for(const o of [this.aim,this.line,this.handle]){o.geometry.dispose();o.material.dispose()}
    for(const pass of this.composer.passes)pass.dispose()
    this.composer.dispose();this.renderer.dispose()
  }
}
