import {View,type Camera} from '../../app/view.js'
import {HeldProps} from '../../app/props.js'
import {Session,modify,patternDefaults,projectSchema,type Project} from '../../sdk/document.js'
import {createRuntime} from '../../sdk/runtime.js'
import {ArtLayers} from './index.js'
import {blank,composition,swapped,layered,miss,type Pattern} from './examples.js'
import * as T from 'three'

const byId=(id:string)=>document.getElementById(id) as HTMLInputElement
const input=byId('scrub'),camera=byId('camera'),version=byId('version'),msg=byId('msg')
const canvas=document.querySelector('canvas')!
const session=new Session(blank())
let n=0,ready=false,playing=false,max=80,stamp=0
const error=(e:string)=>{msg.textContent=e;console.error(e)}
// The host may instantiate its own ArtLayers. Request its classic path, then
// replace the visual meshes in this page only. Keep both comparison paths
// on the same lighting rig even after the host adopts this module.
const url=new URL(location.href)
url.searchParams.set('classicFx','1')
history.replaceState(null,'',url)
const view=new View(canvas,await createRuntime(),{
  pick(){},move(){},curve(){},linked(){},error,loaded(){ready=true},
  measured(_s,p,_last,span){max=Math.ceil(span*p.fps)}
})
const art=new ArtLayers(view.scene)
const props=new HeldProps(new T.Group())
// Only in the standalone review harness. Suppress the original mesh roots after
// View has sampled the runtime, actor pose, attached props and dynamic lights.
view.scene.onBeforeRender=()=>{
  const {actors,skills:[skill],aim,fps}=session.current
  if(!skill||version.value!=='art'||view.actors.size!==actors.length){
    art.update([]);return
  }
  const center=actors[0].pos,actor=view.actors.get(actors[0].id)!.actor
  const yaw=actor.root.rotation.y,time=n/fps
  for(const node of view.scene.children){
    if(node===art.root)continue
    if(node.name==='SkillStudio/Patterns'||node.name==='SkillStudio/FxLab'||
       node.children.some(o=>o.userData.part))node.visible=false
  }
  const layers=view.layers.filter(l=>!l.cast.behavior).map(l=>({
    skill:l.cast.skill,time:l.time,center,yaw,aim:l.cast.aim,hand:props.point(actor,l.cast.skill,l.time),
    frame:{...l.frame,motion:view.frame.motion}
  }))
  art.update(view.layers.length?layers:[{skill,time,center,yaw,hand:props.point(actor,skill,time),frame:view.frame,aim}])
}
const partNames={charge:'蓄势',body:'主体',tail:'拖尾',impact:'命中',status:'持续'} as const
const parts=Object.keys(partNames) as (keyof typeof partNames)[]
function render(frame=n){
  const project=session.current,skill=project.skills[0]
  n=Math.max(0,Math.min(max,frame))
  view.draw({project,skill,camera:camera.value as Camera,showFx:version.value!=='off',
    time:n/project.fps,high:byId('high').checked,offset:0,drawPath:false},true)
  input.max=String(max);input.value=String(n)
  byId('frame').textContent=n+' / '+max+' 帧'
}
function sync(){
  const {skills:[skill]}=session.current
  byId('ok').disabled=byId('no').disabled=!session.pending
  byId('save').disabled=session.pending||!skill
  byId('swap').disabled=!skill
  byId('stack').disabled=!skill||!!session.current.graph||session.current.skills.length>1
  byId('miss').disabled=!skill||session.current.actors.length<2||session.current.skills.length>1
  for(const key of parts){
    byId(key).checked=!!skill?.[key]
    byId(key).disabled=!skill
  }
  byId('stage').value=session.current.scene
  if(skill)byId('pattern').value=skill.pattern??'flight'
  msg.textContent=session.pending?'预览中 · 采用后可保存':skill?.name??'选择一个主题开始'
}
function pause(){
  playing=false
  byId('play').textContent='播放'
}
function preview(p:Project,frame=n){
  pause()
  session.propose(p)
  sync()
  render(frame)
}
for(const key of parts){
  const label=document.createElement('label')
  const check=document.createElement('input')
  check.id=key;check.type='checkbox'
  label.append(check,partNames[key])
  byId('parts').insertBefore(label,msg)
  check.onchange=()=>{
    const p=session.current
    try{preview(modify(p,p.skills[0].id,{[key]:check.checked}))}
    catch(e){sync();msg.textContent=String(e)}
  }
}
function preset(id:'tide'|'silk'){
  const p=composition(id,byId('pattern').value as Pattern)
  p.scene=session.current.scene
  preview(p,Math.round((p.skills[0].release+.1)*p.fps))
}
byId('tide').onclick=()=>preset('tide')
byId('silk').onclick=()=>preset('silk')
byId('stage').onchange=()=>preview({...session.current,scene:byId('stage').value as Project['scene']})
byId('pattern').onchange=()=>{
  const p=session.current,s=p.skills[0]
  if(!s)return
  const pattern=byId('pattern').value as Pattern
  try{preview(modify(p,s.id,{...patternDefaults(s,pattern),action:pattern==='flight'?'cast':pattern==='field'?'gather':'sweep'}))}
  catch(e){sync();msg.textContent=String(e)}
}
byId('swap').onclick=()=>preview(swapped(session.current))
byId('stack').onclick=()=>preview(layered(session.current))
byId('miss').onclick=()=>preview(miss(session.current))
byId('ok').onclick=()=>{session.accept();sync();render()}
byId('no').onclick=()=>{session.cancel();sync();render()}
byId('open').onchange=async()=>{
  try{
    const f=byId('open').files?.[0]
    if(!f)return
    const p=projectSchema.parse(JSON.parse(await f.text()))
    if(!p.skills.length||p.skills.some(s=>s.animation))throw Error('试片页请打开使用内置动作的工程')
    preview(p,Math.round((p.skills[0].release+.1)*p.fps))
  }catch(e){msg.textContent=String(e)}
  byId('open').value=''
}
byId('save').onclick=()=>{
  const p=session.accepted,a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(p,null,2)],{type:'application/json'}))
  a.download=p.skills[0].id+'.skillproject'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
byId('play').onclick=()=>{
  if(playing){pause();return}
  if(n===max)n=0
  playing=true;stamp=performance.now()
  byId('play').textContent='暂停'
}
byId('prev').onclick=()=>{pause();render(n-1)}
byId('next').onclick=()=>{pause();render(n+1)}
input.oninput=()=>{pause();render(Number(input.value))}
for(const e of [version,camera,byId('high')])e.onchange=()=>render()
function loop(t:number){
  if(playing){
    const fps=session.current.fps*Number(byId('rate').value)
    const frames=Math.floor((t-stamp)*fps/1000)
    if(frames>0){stamp+=frames*1000/fps;render((n+frames)%(max+1))}
  }else if(!ready||view.actors.size!==session.current.actors.length)render()
  requestAnimationFrame(loop)
}
new ResizeObserver(()=>render()).observe(canvas)
view.orbit.addEventListener('change',()=>{if(!playing&&camera.value!=='film')requestAnimationFrame(()=>render())})
const gl=view.renderer.getContext()
Object.assign(window,{lab:{
  state:()=>({ready,max,n,fps:session.current.fps,pending:session.pending,skill:session.current.skills[0]?.id,
    gpu:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')!.UNMASKED_RENDERER_WEBGL)}),
  snap:(i:number)=>{
    render(i)
    return {pixels:canvas.toDataURL('image/jpeg',.96).split(',')[1],n,
      contacts:view.frame.contacts,parts:art.pickables.map(m=>m.userData.part),casts:Math.max(1,view.layers.length)}
  }
}})
sync()
render()
requestAnimationFrame(loop)
window.addEventListener('pagehide',()=>{props.dispose();art.dispose();view.dispose()})
