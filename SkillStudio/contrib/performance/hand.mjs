import * as T from 'three'
import {loadActor} from '../../motion/index.js'
import {HeldProps} from '../../app/props.js'
import {createRuntime} from '../../sdk/runtime.js'
import {buildSequence} from '../../sdk/kit.js'
import {Session,emptyProject,pt,projectSchema} from '../../sdk/document.js'
import {plan} from '../intent/index.js'
import {heldExtent,projectHeld,spinScale} from './screen.ts'

const el=id=>document.getElementById(id)
const pad=el('pad'),ctx=pad.getContext('2d'),slider=el('frame')
const blank=emptyProject()
blank.actors[0].pos=pt(0,0)
blank.actors[1].pos=pt(1.28,-.56)
blank.actors[2].pos=pt(-2.26,.42)
blank.aim=pt(2.3,.45)
const runtime=await createRuntime(),cast=await Promise.all(blank.actors.map(a=>loadActor(a.rig)))
const scene=new T.Scene(),cam=new T.PerspectiveCamera(41,16/9,.05,60)
const renderer=new T.WebGLRenderer({canvas:el('view'),preserveDrawingBuffer:true,antialias:true})
scene.background=new T.Color('#18263b')
const light=new T.DirectionalLight(0xffeddb,2.15)
light.position.set(-3,7,5)
const rim=new T.DirectionalLight(0x94e5ff,2.6)
rim.position.set(2,4,-4)
scene.add(...cast.map(a=>a.root),light,rim,new T.HemisphereLight(0xd2e9ff,0x9885ad,1.6))
const held=new HeldProps(scene)
const ground=new T.Mesh(new T.CircleGeometry(7,96),new T.MeshStandardMaterial({color:0x2d4458}))
ground.rotation.x=-Math.PI/2;scene.add(ground)
const grid=new T.GridHelper(9,18,0x7593a7,0x465c74)
grid.position.y=.001;scene.add(grid)
function circle(rad,width,color,opacity){
  const mesh=new T.Mesh(new T.RingGeometry(rad-width,rad,100),new T.MeshBasicMaterial({color,transparent:true,opacity,depthWrite:false}))
  mesh.rotation.x=-Math.PI/2;mesh.position.y=.006
  scene.add(mesh);return mesh
}
const region=circle(1,1,0x3be5d6,.19),edge=circle(1,.012,0x75ffda,.95)
const marks=blank.actors.map(a=>circle(a.radius,.022,0xffb465,.9))
const ray=new T.Raycaster(),plane=new T.Plane(new T.Vector3(0,1,0),0)
let session=new Session(blank),selected=null,saved=null,reverse=false,playing=false,fields=[],stroke,context,sequence,last,trial=0
const notice=text=>el('hint').textContent=text
const skill=()=>session.current.skills.find(s=>s.id===selected)
const pixel=p=>{
  const v=p.clone().project(cam)
  return {x:(1+v.x)*pad.width/2,y:(1-v.y)*pad.height/2}
}
function castPose(s,t){
  const age=t-s.release,rotating=!!s.spin&&s.pattern==='field'
  const elapsed=rotating?T.MathUtils.clamp(age,0,s.duration):0
  const time=t-elapsed
  const angle=elapsed*(s.spin??0)*Math.PI*2
  const active=rotating&&age>=0&&age<s.duration
  return {angle,active,pose:{time,action:s.action,power:s.power,hand:s.hand,release:s.release,duration:s.release+s.recovery}}
}
function pick(){
  const s=skill(),p=session.current
  if(!s)return
  return projectHeld(held.root,s,p.actors[0].id,0,+slider.value/p.fps,cam,pad.width,pad.height,cast.map(a=>a.root))
}
function draw(){
  const p=session.current,s=skill(),f=+slider.value,t=f/p.fps
  const pose=s&&castPose(s,t)
  const result=sequence?.sample(t)
  const caster=cast[0],base=p.actors[0].pos
  const yaw=Math.atan2(p.aim.x-base.x,p.aim.z-base.z)
  cast.forEach((a,i)=>{
    const q=p.actors[i],m=result?.motion.find(o=>o.target===q.id),pos=m?.pos??q.pos
    a.root.position.copy(pos)
    a.root.rotation.y=i?Math.atan2(base.x-pos.x,base.z-pos.z):yaw+(pose?.angle??0)
    a.sample(!i&&s?pose.pose:{action:'idle',duration:1,time:t,release:.5,hand:'right',power:1})
    marks[i].position.set(pos.x,.014,pos.z)
    marks[i].material.color.setHex(i===0?0x81cada:pos.y>.001?0xffed98:0xffb495)
  })
  // 独立试验台只在最终显示层缩放。以原尺寸挂回当前手掌，每次求值都从 1 倍开始。
  held.update(caster,s?{...s,propScale:1}:undefined,t)
  if(pose?.active)held.root.scale.multiplyScalar(spinScale(s,t))
  held.root.updateMatrixWorld(true)
  for(const mesh of [region,edge]){
    mesh.visible=!!s&&el('fx').checked&&(s.showRange||s.spin)&&(t<s.release+s.duration)
    mesh.scale.setScalar(s?.area??1);mesh.position.set(base.x,.009,base.z)
  }
  region.material.opacity=s&&t>=s.release?.29:.14
  renderer.render(scene,cam)
  const axis=heldExtent(held.root)
  const moving=cast.slice(1).filter(a=>a.root.position.y>.001)
  last={id:selected,frame:f,angle:caster.root.rotation.y,scale:held.root.visible?held.root.scale.y:0,
    extent:axis?.length??0,tip:axis&&pixel(axis.tip),grip:axis&&pixel(axis.grip),
    palm:caster.point(s?.hand==='left'?'left':'right'),gripError:axis?.grip.distanceTo(caster.point(s?.hand==='left'?'left':'right')),
    area:region.visible?region.scale.x:0,contacts:result?.contacts??[],heights:cast.map(a=>a.root.position.y)}
  el('info').textContent=(session.pending?'预览中   ·   ':'')+(s?
    '范围 '+s.area+' 米   ·   '+(s.spin?s.spin+' 圈/秒   ·   此刻 '+held.root.scale.y.toFixed(2)+' 倍':
    '等待 '+s.release+' 秒   ·   '+moving.length+' 人腾空'):'在地面画一圈试试')
  el('counter').textContent='第 '+f+' 帧'
  return last
}
function clear(){stroke=undefined;fields=[];context=undefined;ctx.clearRect(0,0,pad.width,pad.height)}
function update(){
  const p=session.current,s=skill()
  el('node').replaceChildren(new Option('画新的一招',''),...p.skills.filter(q=>!p.graph?.behaviors?.[q.id]).map(q=>new Option(q.name,q.id)))
  el('node').value=selected??''
  const labels={prop:'手里的剑',area:'脚下范围',spin:'转圈',path:'路线'}
  el('marks').replaceChildren(new Option('找回画过的地方',''),...(p.ink??[]).map((ink,i)=>
    new Option((i+1)+' · '+labels[ink.part]+' · 第 '+Math.round(ink.time*p.fps)+' 帧',String(i))))
  el('marks').disabled=!p.ink?.length
  el('save').disabled=session.pending||p.skills.length===0
  el('cancel').disabled=el('accept').disabled=!session.pending
  sequence=s?buildSequence(runtime,p.skills,s.id,p.actors,(_,__,actors)=>({origins:[actors[0].pos],aim:p.aim}),p.graph?.edges,p.graph?.behaviors):undefined
  slider.max=String(Math.ceil((s?Math.max(s.release+s.duration+s.recovery,4):4)*p.fps))
  clear();draw()
}
function stop(){playing=false;el('play').textContent='播放'}
function seek(n){stop();clear();slider.value=String(n);draw()}
function camera(){
  stop();clear()
  pad.width=pad.clientWidth;pad.height=pad.clientHeight
  renderer.setSize(pad.width,pad.height,false)
  cam.aspect=pad.width/pad.height;cam.updateProjectionMatrix()
  cam.position.set(reverse?-1:1,reverse?2.05:4.72,reverse?-5.8:6.15)
  cam.lookAt(0,.75,0);draw()
}
function at(e){
  const b=pad.getBoundingClientRect()
  return {x:(e.clientX-b.left)*pad.width/b.width,y:(e.clientY-b.top)*pad.height/b.height}
}
function projectGround(p){
  ray.setFromCamera(new T.Vector2(p.x*2/pad.width-1,1-p.y*2/pad.height),cam)
  const q=ray.ray.intersectPlane(plane,new T.Vector3())
  return q?{x:q.x,y:q.z}:null
}
function snapshot(){
  const p=session.current,b=pick(),foot=cast[0].root.position
  return {frame:+slider.value,revision:session.revision,activeId:selected,selectedIds:selected?[selected]:[],
    center:{x:foot.x,y:foot.z},blades:b?[b]:[],actors:cast.map((a,i)=>({id:p.actors[i].id,pixel:pixel(a.point('chest'))}))}
}
pad.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0||stroke)return
  stop()
  if(fields.length>=2)clear()
  context??=snapshot()
  pad.setPointerCapture(e.pointerId)
  stroke={id:e.pointerId,pixels:[at(e)]}
}
function add(e){
  if(e.pointerId!==stroke?.id)return
  const q=at(e),prev=stroke.pixels.at(-1)
  if(Math.hypot(q.x-prev.x,q.y-prev.y)<1)return
  if(stroke.pixels.length>=4096){clear();notice('请分成两次画。');return}
  stroke.pixels.push(q)
  ctx.beginPath();ctx.moveTo(prev.x,prev.y);ctx.lineTo(q.x,q.y)
  ctx.strokeStyle=fields.length?'#8effd4':'#ffd777';ctx.lineWidth=3;ctx.stroke()
}
pad.onpointermove=add
pad.onpointerup=e=>{
  add(e)
  if(e.pointerId!==stroke?.id)return
  const pixels=stroke.pixels,ground=pixels.map(projectGround)
  fields.push({pixels,ground:ground.every(Boolean)?ground:undefined});stroke=undefined
  notice(fields.length===1&&skill()?.spin?'如果圈的是剑，从手边再画到想要的长度。':'点击预览，或者继续补上文字。')
}
pad.onpointercancel=()=>clear()
pad.onlostpointercapture=()=>{if(stroke)clear()}
el('try').onclick=async()=>{
  const ticket=++trial
  stop()
  const p=session.current,c=context??snapshot()
  const drawing={...c,strokes:structuredClone(fields)}
  try{
    const result=await plan({project:p,drawing,revision:session.revision,activeId:selected,selectedIds:selected?[selected]:[],
      time:+slider.value/p.fps,text:el('words').value})
    if(ticket!==trial||+slider.value!==c.frame||selected!==c.activeId||p!==session.current)throw Error('画面变了，请重画。')
    if(result.unresolved.length)throw Error(result.unresolved[0])
    if(!session.pending)saved=selected
    let candidate=result.project
    if(fields.length&&result.selectedId){
      const s=candidate.skills.find(x=>x.id===result.selectedId)
      const part=fields.length===2?'prop':s.spin&&!selected?'spin':'area'
      const strokes=fields.map(({pixels})=>({points:Array.from({length:Math.min(128,pixels.length)},(_,i)=>{
        const point=pixels[Math.round(i*(pixels.length-1)/Math.max(1,Math.min(128,pixels.length)-1))]
        return {x:T.MathUtils.clamp(point.x/pad.width,0,1),y:T.MathUtils.clamp(point.y/pad.height,0,1)}
      })}))
      candidate={...candidate,ink:[...(candidate.ink??[]),{skillId:s.id,part,time:c.frame/p.fps,strokes}]}
    }
    session.propose(candidate,result.revision)
    selected=result.selectedId;el('words').value=''
    update();notice(result.summary)
  }catch(e){notice(e.message)}
}
el('words').onkeydown=e=>{if(e.key==='Enter')el('try').click()}
el('clear').onclick=clear
el('camera').onclick=()=>{reverse=!reverse;camera()}
el('accept').onclick=()=>{session.accept();saved=selected;update();notice('已采用，可以继续圈选。')}
el('cancel').onclick=()=>{session.cancel();selected=saved;update();notice('已恢复到上次采用的样子。')}
el('new').onclick=()=>{selected=null;seek(0);update()}
el('node').onchange=e=>{selected=e.target.value||null;stop();update()}
el('marks').onchange=e=>{
  if(e.target.value==='')return
  const p=session.current,m=p.ink[+e.target.value]
  selected=m.skillId
  stop();update();seek(Math.round(m.time*p.fps))
  notice(m.part==='prop'?'又回到这把剑了。圈住它，再画出想要的长度。':'回到画这一笔的时候了。可以在这里重画。')
}
el('fx').onchange=draw
el('save').onclick=()=>{
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(session.accepted,null,2)]));a.download='画在这一帧.skillproject';a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
el('load').onclick=()=>el('file').click()
el('file').onchange=async e=>{
  try{
    const p=projectSchema.parse(JSON.parse(await e.target.files[0].text()))
    if(p.actors.length!==cast.length||p.actors.some((a,i)=>a.rig!==blank.actors[i].rig)||p.skills.some(s=>s.pattern!=='field'&&!p.graph?.behaviors?.[s.id]))
      throw Error('这里只复核本页保存的三人范围工程。')
    if(session.pending)throw Error('请先采用或取消当前预览。')
    stop();session=new Session(p);selected=saved=p.skills[0]?.id??null;update();notice('工程已重新打开。')
  }catch(e){notice(e.message)}finally{e.target.value=''}
}
slider.oninput=()=>seek(slider.value)
el('prev').onclick=()=>seek(+slider.value-1)
el('next').onclick=()=>seek(+slider.value+1)
el('play').onclick=()=>{
  if(playing)return stop()
  clear();playing=true;el('play').textContent='暂停'
  const first=+slider.value===+slider.max?0:+slider.value,now=performance.now()
  const step=stamp=>{
    if(!playing)return
    slider.value=String(first+Math.floor((stamp-now)*session.current.fps/1000))
    draw();if(+slider.value>=+slider.max)stop();else requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}
window.onresize=camera;camera();update()
if(location.search.includes('review'))window.handReview={
  get:()=>({last,project:session.current,pending:session.pending,ink:snapshot(),notice:el('hint').textContent,fields}),
  world:(x,z)=>pixel(new T.Vector3(x,0,z)),
  // 只测宿主挂点的缩放曲线。保留演员姿势，同一帧先后求 1 倍和工程尺寸。
  hostScales:()=>{
    const p=session.current,s=skill(),rows=[]
    for(let f=0;f<=+slider.max;f++){
      const time=f/p.fps
      held.update(cast[0],{...s,propScale:1},time)
      const base=heldExtent(held.root).length
      held.update(cast[0],s,time)
      const ratio=heldExtent(held.root).length/base
      const inside=time>=s.release&&time<s.release+s.duration
      rows.push({frame:f,inside,ratio})
    }
    draw()
    return rows
  },
  frame:n=>{seek(n);return {...last,jpg:renderer.domElement.toDataURL('image/jpeg',.96)}}
}
