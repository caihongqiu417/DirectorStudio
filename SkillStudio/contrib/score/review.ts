/** 仅用于离线原速复拍。宿主只读图事件和 SDK 的实际骨骼、轨迹。 */
import * as T from 'three'
import {loadActor,type Pose} from '../../motion/index.js'
import {createRuntime} from '../../sdk/runtime.js'
import type {Project} from '../../sdk/document.js'
import type {Point,Skill} from '../../sdk/model.js'
import {compileScore,fromProject,type ScoreEvent,type Input,type Score,type ScoreOptions} from './index.js'
import {extend,keys} from './example.js'

const vec=(p:Point)=>new T.Vector3(p.x,p.y,p.z)
const plain=({x,y,z}:Point)=>({x,y,z})
const pi=Math.PI
const width=896,height=504
const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,width/height,.05,70)
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.setSize(width,height)
const output=document.createElement('canvas')
output.width=width;output.height=height
const screen=output.getContext('2d')!
const light=new T.DirectionalLight(0xffefdb,2.1)
light.position.set(4,6,4)
scene.add(light,new T.HemisphereLight(0xc2ecff,0xffcfb5,1.9))
const back=new T.DirectionalLight(0x92e3ff,2.2)
back.position.set(-4,4,-4)
scene.add(back)
scene.fog=new T.FogExp2('#37567d',.039)
function sky(){
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  const c=canvas.getContext('2d')!
  const g=c.createLinearGradient(0,0,0,height*.6)
  g.addColorStop(0,'#101a3d');g.addColorStop(.5,'#355584');g.addColorStop(1,'#f7b58d')
  c.fillStyle=g;c.fillRect(0,0,width,height)
  for(let i=0;i<140;i++){
    c.fillStyle=i%3?'#a4cdfc66':'#ffe6b3'
    c.fillRect((i*817)%width,(i*113)%214,i%3?1:1.6,i%3?1:1.6)
  }
  for(let i=0;i<3;i++){
    c.beginPath();c.moveTo(0,height)
    for(let x=0;x<=width;x+=8)c.lineTo(x,180+i*32+19*Math.sin(x*.025+i)+7*Math.sin(x*.08+i)+4*Math.sin(x*.49))
    c.lineTo(width,height);c.fillStyle=['#475780','#374569','#233655'][i];c.fill()
  }
  const tex=new T.CanvasTexture(canvas)
  tex.colorSpace=T.SRGBColorSpace
  return tex
}
scene.background=sky()
const circle=new T.CircleGeometry(1,64),stone=new T.CylinderGeometry(1,1.04,.1,64)
const gem=new T.OctahedronGeometry(),ring=new T.RingGeometry(.974,1,80)
const mat=(color:string)=>new T.MeshBasicMaterial({color,side:T.DoubleSide})
function solid(g:T.BufferGeometry,color:string){
  const m=new T.Mesh(g,mat(color))
  scene.add(m)
  return m
}
const floor=solid(stone,'#233753')
floor.scale.set(7,1,7)
floor.position.y=-.05
for(const r of [2.85,3,4.8,6.8]){
  const m=solid(new T.RingGeometry(r-.018,r,96),'#3b5574')
  m.rotation.x=-pi/2;m.position.y=.004
}
for(let i=0;i<64;i++){
  const a=i*pi/32
  const m=solid(gem,i%4?'#648090':'#c3ac78')
  m.position.set(Math.sin(a)*3.2,.005,Math.cos(a)*3.2)
  m.rotation.y=a
  m.scale.set(.05,.004,i%4?.08:.17)
}
for(let i=0;i<26;i++){
  const a=i*2*pi/26,r=9+(i*7)%5
  const cliff=new T.Mesh(new T.ConeGeometry(1,2,5),new T.MeshLambertMaterial({color:i%2?'#396076':'#294c66'}))
  cliff.position.set(Math.cos(a)*r,-1.5,Math.sin(a)*r)
  cliff.scale.set(4,1.3+Math.sin(i*9)*.45,3.5)
  scene.add(cliff)
}
for(let i=0;i<56;i++){
  const a=i*3.81,p=solid(gem,'#ffe5a7')
  p.scale.set(.017,.03,.017)
  p.position.set(Math.cos(a)*7,.3+(i*23%49)*.08,Math.sin(a)*7)
}
const shadows=[solid(circle,'#1b3046'),solid(circle,'#1b3046')]
for(const m of shadows){m.scale.set(.46,.24,1);m.rotation.x=-pi/2}
const pool:T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>[]=[]
let used=0
function fx(g:T.BufferGeometry,p:T.Vector3,r:number,color:string,opacity=1){
  let m=pool[used++]
  if(!m){
    m=solid(g,color)
    m.material.transparent=true
    m.material.depthWrite=false
    m.material.blending=T.NormalBlending
    pool.push(m)
  }
  m.visible=true
  m.geometry=g;m.position.copy(p);m.rotation.set(0,0,0);m.scale.setScalar(r)
  m.material.color.set(color);m.material.opacity=opacity
  return m
}
const glow=()=> {
  const c=document.createElement('canvas');c.width=c.height=128
  const ctx=c.getContext('2d')!,g=ctx.createRadialGradient(64,64,1,64,64,64)
  g.addColorStop(0,'white');g.addColorStop(.22,'#ffffffa0');g.addColorStop(1,'#ffffff00')
  ctx.fillStyle=g;ctx.fillRect(0,0,128,128)
  const mesh=new T.InstancedMesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({
    map:new T.CanvasTexture(c),blending:T.AdditiveBlending,transparent:true,depthWrite:false
  }),128)
  mesh.frustumCulled=false
  mesh.setColorAt(0,new T.Color(0xffffff))
  mesh.renderOrder=1
  mesh.count=0
  scene.add(mesh)
  return mesh
}
const mist=glow()
function halo(p:T.Vector3,size:number,color:string){
  const i=mist.count++
  mist.setMatrixAt(i,new T.Matrix4().compose(p,camera.quaternion,new T.Vector3(size,size,size)))
  mist.setColorAt(i,new T.Color(color).multiplyScalar(.38))
}
function star(p:T.Vector3,size:number,color:string,angle:number){
  const m=fx(gem,p,size,color)
  m.scale.y*=1.6;m.rotation.set(.18,angle,.32)
  halo(p,size*4.6,color)
}
function loop(p:T.Vector3,r:number,color:string,opacity:number,flat=false){
  const m=fx(ring,p,r,color,opacity)
  if(flat)m.rotation.x=-pi/2
  else m.quaternion.copy(camera.quaternion)
}
function posture(s:Skill,time:number):Pose{
  return {action:s.action,hand:s.hand,power:s.power,release:s.release,time,duration:s.release+s.recovery}
}
async function prepare(project:Project,windowFrames:number,inputs:Input[]=keys,saved?:{score:Score;options:ScoreOptions}){
  const engine=await createRuntime()
  const [a,b]=project.actors
  const [caster,other]=await Promise.all([loadActor(a.rig),loadActor(b.rig)])
  for(const [actor,from,to,i] of [[caster,a,{pos:project.aim},0],[other,b,a,1]] as const){
    actor.root.position.copy(from.pos)
    actor.root.rotation.y=Math.atan2(to.pos.x-from.pos.x,to.pos.z-from.pos.z)
    scene.add(actor.root)
    shadows[i].position.copy(from.pos);shadows[i].position.y=.009
  }
  const s=project.skills[0]
  const source=fromProject(project,engine,{bind(skill){
    caster.sample(posture(skill,skill.release))
    return {origins:[plain(caster.point(skill.hand))],aim:project.aim}
  }})
  const {sequence}=source
  const options=saved?.options??source.options
  if(!saved)options.inputs!.push(...inputs)
  else inputs=(options.inputs??[]).filter(e=>e.kind==='key')
  const score=saved?.score??extend(source.score,windowFrames)
  const take=compileScore(score,options)
  if(!take.ok)throw Error(JSON.stringify(take.diagnostics))
  const collision=options.inputs?.find(e=>e.kind==='collision')!
  const start=collision?.frame??-1
  const hit=vec(collision?.point??project.aim)
  const goal=vec(b.pos).add(new T.Vector3(0,1.23,0))
  function echo(f:number){
    const t=(f-start)/30,u=Math.min(1,t*4)
    return hit.clone().lerp(goal,u).add(new T.Vector3(Math.cos(t*6)*.23-Math.sign(b.pos.x-a.pos.x)*.72,.1*Math.sin(t*4)+.17,Math.sin(t*6)*.54).multiplyScalar(u))
  }
  const pull=take.events.find(e=>e.channel==='recall')
  let palm=new T.Vector3()
  if(pull){
    caster.sample(posture(s,pull.until/30))
    palm=caster.point(s.hand)
  }
  const log:{frame:number;hand:Point;shots:Point[];events:number[];contact:number}[]=[]
  function draw(frame:number,view:string){
    const t=frame/project.fps,state=take.sample(frame)
    const fixed=view==='fixed',reverse=view==='reverse',push=view==='play'
    const z=reverse?-1:1,u=push?Math.sin(pi*frame/120)**2:0
    camera.position.set(z*(.7-u*1.6),2.4+.38*u,z*(7.22-.35*u))
    camera.lookAt(0,.94,0)
    const act=state.active.find(e=>e.channel==='action')
    const idle:Pose={action:'idle',time:t,duration:1,power:1,hand:'right',release:.2}
    caster.sample(act?posture(s,t):idle)
    const hand=caster.point(s.hand)
    if(state.active.some(e=>e.channel==='recall'&&state.active.some(a=>a.id===e.ref)))throw Error('去程没有结束')
    const dt=(frame-start)/30
    other.sample(start>=0&&dt>=0&&dt<.62?{...idle,time:dt,action:'hit',duration:.62}:idle)
    for(const m of pool)m.visible=false
    used=0;mist.count=0
    const shots=sequence!.sample(t).layers[0]?.frame.shots??[]
    log.push({frame,hand:plain(hand),shots:shots.map(s=>s.pos),events:state.events.map(e=>e.id),contact:start})
    function paint(e:ScoreEvent){
      const age=frame-e.frame,f=age/(e.until-e.frame),fade=Math.min(1,(e.until-frame)/6)
      const blue=s.color,gold='#ffbe57'
      if(e.params?.part==='charge'){
        star(hand,.022+f*.087,blue,t*6)
        for(let j=0;j<6;j++){
          const a=j*pi/3+t*8,r=(1-f)*.38+.05
          fx(gem,hand.clone().add(new T.Vector3(Math.cos(a)*r,Math.sin(a)*r,0)),.03,blue,f)
        }
      }
      if(e.params?.part==='body')for(const shot of shots)star(vec(shot.pos),.14,blue,t*6)
      if(e.params?.part==='trail')for(const {trail} of shots)trail.slice(-24).forEach((p,j)=>{
        const u=(j+1)/Math.min(24,trail.length)
        fx(gem,vec(p),u*.064,blue,u*.76)
      })
      if(e.channel==='zone'){
        const p=vec(e.point!);p.y=.033
        const r=Number(e.params!.radius)*Math.min(1,.35+age/6)
        loop(p,r,blue,fade,true);loop(p,r*.9,blue,.4*fade,true)
        for(let i=0;i<12;i++){
          const a=i*pi/6+t
          const m=fx(gem,p.clone().add(new T.Vector3(Math.cos(a)*r,.05,Math.sin(a)*r)),.04,blue,fade)
          m.scale.y=.12
        }
      }
      if(e.channel==='mark'){
        for(let i=0;i<Number(e.value);i++){
          const p=goal.clone().add(new T.Vector3((i-(Number(e.value)-1)*.5)*.14,.82,0))
          fx(gem,p,.05,gold,fade).scale.y=.09
        }
      }
      if(e.channel==='trajectory'&&e.name==='余星')star(echo(frame),.105,blue,t*6)
      if(e.channel==='recall'){
        const path=(x:number)=>echo(e.frame).lerp(palm,x).add(new T.Vector3(0,Math.sin(x*pi)*.62,0))
        star(path(f),.12,gold,t*6)
        for(let j=1;j<12;j++)fx(gem,path(Math.max(0,f-j*.025)),.063-j*.004,gold)
      }
      if(e.channel==='vfx'&&!e.params?.part){
        const p=e.name==='归掌'?hand:e.name==='初芒'?hit:goal
        const color=String(e.params?.color??(e.name==='初芒'?blue:gold))
        const r=(.15+.85*Math.sin(f*pi/2))*Number(e.params?.radius??.57)
        loop(p,r,color,fade)
        for(let i=0;i<10;i++){
          const a=i*pi*.2+e.frame*.1+f*.6
          const part=fx(gem,p.clone().add(new T.Vector3(Math.cos(a)*r,Math.sin(a)*r,Math.cos(2*a)*r*.3)),.048,color,fade)
          part.scale.y=.13*fade;part.rotation.z=a-pi/2
        }
      }
    }
    if(!fixed)for(const e of state.active){
      if(view==='single'&&!e.params?.part&&e.name!=='初芒')continue
      paint(e)
    }
    mist.instanceMatrix.needsUpdate=true
    if(mist.instanceColor)mist.instanceColor.needsUpdate=true
    renderer.render(scene,camera)
    screen.drawImage(renderer.domElement,0,0)
    screen.fillStyle='#eafaff'
    screen.font='bold 14px "Microsoft YaHei"'
    screen.fillText('拾星回响   /   '+(fixed?'全身':reverse?'反面':view==='single'?'主体':view==='stack'?'叠层':'演出'),24,32)
    screen.font='14px Consolas'
    screen.fillText('F '+String(frame).padStart(3,'0')+'   30 FPS',width-143,32)
    for(const k of inputs)if(!fixed&&view!=='single'&&frame>=k.frame&&frame<k.frame+10)screen.fillText(k.name,width/2,height-35)
    return output.toDataURL('image/jpeg',.94).split(',')[1]
  }
  return {score,options,events:take.events,origin:sequence!.casts[0].origins[0],draw,log,
    dispose(){caster.dispose();other.dispose()}}
}
Object.assign(window,{prepare})
