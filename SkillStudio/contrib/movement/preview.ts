import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {emptyProject,createSkill,Session,type Project} from '../../sdk/document'
import {sampleTravel} from './index'

const session=new Session(emptyProject(['astral','ranger']))
const el=(id:string)=>document.getElementById(id)!
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.setSize(640,360)
el('stage').append(renderer.domElement)
const scene=new T.Scene()
scene.background=new T.Color(0x273749)
const camera=new T.PerspectiveCamera(32,640/360,.1,100)
scene.add(new T.HemisphereLight(0xfff3db,0x939ec0,2.3))
const light=new T.DirectionalLight(0xffdfaa,2.8)
light.position.set(-4,6,3);scene.add(light)
const floor=new T.GridHelper(18,36,0x778599,0x44556a)
scene.add(floor)
const ring=new T.Mesh(new T.RingGeometry(.42,.47,48),new T.MeshBasicMaterial({color:0x74e3da,side:T.DoubleSide}))
ring.rotation.x=-Math.PI/2;scene.add(ring)
const rigs=await Promise.all(['astral','ranger'].map(async id=>{
  const g=await new GLTFLoader().loadAsync('/actors/'+id+'.glb')
  const body=g.scene,root=new T.Group()
  const bounds=new T.Box3().setFromObject(body)
  body.scale.setScalar(1.72/(bounds.max.y-bounds.min.y))
  body.position.y=-bounds.min.y*body.scale.y
  root.add(body);scene.add(root)
  const mixer=new T.AnimationMixer(body)
  const actions=['Idle_Loop','Jog_Fwd_Loop'].map(name=>mixer.clipAction(g.animations.find(a=>a.name===name)!).play())
  return {root,mixer,actions}
}))
let frame=0,view=0,playing=false,epoch=0
function draw(f:number,v=view){
  frame=f;view=v
  const p=session.current,s=p.skills[0],t=f/p.fps
  const plan={mode:s?.path==='return'?'return':s?.action==='leap'?'blink':'dash',start:s?.release??0,duration:s?.recovery??1,range:s?.range??0} as const
  const states=sampleTravel(plan,p.actors,t,p.aim)
  rigs.forEach(({root,mixer,actions},i)=>{
    const a=p.actors[i],state=states[a.id]
    const {pos,yaw}=state.pose
    root.position.set(pos.x,pos.y,pos.z);root.rotation.y=i?-1:yaw
    const weight=Math.min(1,Math.hypot(state.velocity.x,state.velocity.z)/2)
    actions[0].setEffectiveWeight(1-weight);actions[1].setEffectiveWeight(weight)
    mixer.setTime(t)
  })
  ring.position.copy(rigs[0].root.position);ring.position.y+=.015
  ring.visible=v===1&&!!s&&t>=plan.start&&t<=plan.start+plan.duration
  camera.position.set(v===2?2:0,2.3,v===2?-8:v===1?8-.45*Math.sin(t):8)
  camera.lookAt(-.5,.8,0);renderer.render(scene,camera)
  ;(el('seek') as HTMLInputElement).value=String(f)
}
function propose(){
  const p=structuredClone(session.accepted)
  p.actors=p.actors.slice(0,2);p.aim={x:.8,y:0,z:0}
  const skill=p.skills[0]??createSkill('折光步','travel')
  const mode=(el('mode') as HTMLSelectElement).value
  Object.assign(skill,{path:mode==='return'?'return':'line',action:mode==='blink'?'leap':'cast',range:Number((el('range') as HTMLInputElement).value),release:.3,recovery:1.8,effect:'none'})
  p.skills=[skill];p.graph={edges:[],positions:{travel:{x:0,y:0}}}
  session.propose(p);draw(frame)
}
el('preview').onclick=propose
el('accept').onclick=()=>{session.accept();draw(frame)}
el('cancel').onclick=()=>{session.cancel();draw(frame)}
el('swap').onclick=()=>{
  const p=structuredClone(session.accepted)
  for(const a of p.actors)a.pos.x*=-1
  p.aim.x*=-1;session.propose(p);draw(frame)
}
el('view').onclick=()=>draw(frame,(view+1)%3)
el('seek').oninput=e=>{playing=false;draw(Number((e.target as HTMLInputElement).value))}
function tick(now:number){if(playing){draw(Math.floor((now-epoch)*session.current.fps/1000)%76);requestAnimationFrame(tick)}}
el('play').onclick=()=>{playing=!playing;epoch=performance.now()-frame*1000/session.current.fps;if(playing)requestAnimationFrame(tick)}
el('save').onclick=()=>{
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(session.accepted,null,2)]))
  a.download='折光步.skillproject';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
el('open').onchange=async e=>{
  const file=(e.target as HTMLInputElement).files?.[0]
  if(file){const p=JSON.parse(await file.text()) as Project
    if(p.actors.length!==2||p.actors[0].rig!=='astral'||p.actors[1].rig!=='ranger')throw Error('请选择本示例保存的双人作品')
    session.propose(p);session.accept()
    const s=p.skills[0];(el('range') as HTMLInputElement).value=String(s.range)
    ;(el('mode') as HTMLSelectElement).value=s.path==='return'?'return':s.action==='leap'?'blink':'dash'
    draw(0)}
}
Object.assign(window,{travelDemo:{draw:(f:number,v:number)=>{
  draw(f,v)
  return renderer.domElement.toDataURL()
},project:()=>session.accepted}})
draw(0)
