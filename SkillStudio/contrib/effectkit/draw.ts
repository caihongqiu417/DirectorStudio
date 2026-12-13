import * as T from 'three'
import {loadActor} from '../../motion/index.js'
import {createRuntime} from '../../sdk/runtime.js'
import {modify,Session,projectSchema} from '../../sdk/document.js'
import {Display,floor} from './display.js'
import {inkSchema,emptyInk,inkFx,inkAnchors,bladeHeight,reviseFxStroke,compileFx,sampleFx,insideFxLoop,
  type FxPoint,type FxInk,type InkMode,type FxCommand} from './index.js'
import {emptyStage,inkSequence,startInk} from './ink-host.js'

const el=(id:string)=>document.getElementById(id) as HTMLInputElement
const note=(s:string)=>el('status').textContent=s
const surface=document.querySelector<HTMLCanvasElement>('#ink')!
const pen=surface.getContext('2d')!
const scene=new T.Scene(),display=new Display()
scene.add(display.root);floor(scene)
const renderer=new T.WebGLRenderer({canvas:document.querySelector<HTMLCanvasElement>('#scene')!,antialias:true,preserveDrawingBuffer:true})
const camera=new T.OrthographicCamera(-4,4,2.25,-2.25,.01,60)
const session=new Session(emptyStage())
const runtime=await createRuntime()
const actors=await Promise.all(session.current.actors.map(a=>loadActor(a.rig)))
const pads=actors.map((actor,i)=>{
  const pad=new T.Mesh(new T.CircleGeometry(session.current.actors[i].radius,48),new T.MeshBasicMaterial({color:0x101b2a}))
  pad.rotation.x=-Math.PI/2;scene.add(actor.root,pad)
  return pad
})
let base:FxInk|undefined,next:FxInk|undefined,selected:string|undefined,old=false,frame=0,playing=false
let outline:FxCommand|undefined
const current=()=>session.pending?next:base
function setup(){
  const project=old?session.accepted:session.current,ink=old?base:current()
  if(!ink)return {project}
  const s=project.skills.find(a=>a.id===ink.node)!
  return {project,ink,s,seq:inkSequence(runtime,project,ink),fx:compileFx(inkFx(s,ink,project.fps))}
}
let state=setup()
function draw(n=frame){
  const {project:p,s,seq,fx,ink}=state
  frame=Math.max(0,Math.min(90,n))
  const t=frame/p.fps
  const result=seq?.sample(t)
  const yaw=el('view').value
  camera.position.set(...(yaw==='front'?[0,6,8]:yaw==='back'?[0,6,-8]:[0,11,1.5]) as [number,number,number])
  camera.lookAt(0,.78,0);camera.updateMatrixWorld()
  const lifts:number[]=[]
  actors.forEach((actor,i)=>{
    const a=p.actors[i],position=result?.motion.find(x=>x.target===a.id)?.pos??a.pos
    lifts.push(position.y)
    const u=s?.spin?Math.min(s.duration,Math.max(0,t-s.release)):0
    actor.root.rotation.y=i?-Math.PI/2:Math.PI/2-u*(s?.spin??0)*2*Math.PI*(ink?.direction??1)
    actor.root.position.copy(position)
    actor.sample(!i&&s?{...s,time:t,duration:s.release+s.recovery}:
      {time:t,duration:1,action:'idle',power:1,release:.5,hand:'right'})
    pads[i].position.set(position.x,.026,position.z)
    pads[i].material.color.set(position.y>.001?0xffb84b:0x101b2a)
  })
  const fxFrame=fx&&ink?sampleFx(fx,frame,inkAnchors(ink,p.actors[0].pos,s)):
    {frame,commands:[],stats:{points:0,dropped:0,missing:[],truncated:false}}
  outline=fxFrame.commands.find(c=>c.layerId==='outline')
  display.draw(el('show').checked?fxFrame:{...fxFrame,commands:[]},camera)
  renderer.render(scene,camera)
  el('tick').value=String(frame)
  el('counter').textContent=frame+' / 90 帧 · 30 fps'
  const targets=seq?.casts.find(c=>c.behavior?.kind==='launch')?.targets??[]
  const report={frame,lifts,targets,selected,skill:s,ink,outline:outline?.points,commands:fxFrame.commands.map(c=>c.id)}
  surface.dataset.report=JSON.stringify(report)
  el('report').textContent=s?'半径 '+s.area.toFixed(2)+' m　'+(s.spin?
    s.spin+' 圈/秒　轮廓 '+s.propScale!.toFixed(2)+' 倍':'蓄力 '+s.release+' 秒　击飞 '+targets.length+' 人'):'从空工程画起'
  el('pick').disabled=!outline
}
function pause(){playing=false;el('play').textContent='播放'}
function sync(msg:string){
  old=false;pause();state=setup()
  el('compare').textContent='对比原版'
  for(const k of ['ok','cancel','compare'])el(k).disabled=!session.pending
  for(const k of ['save','project'])el(k).disabled=session.pending||!base
  note(msg);draw()
}
function choose(){
  if(!outline)throw Error('请先停在有光片的作品帧')
  selected='outline';el('mode').value='redraw'
  note('已选光片 · 画线、重画轮廓或输入新要求');draw()
}
function apply(stroke:FxPoint[],mode:InkMode,image=false){
  if(old)throw Error('请先切回候选')
  const text=el('text').value.trim()
  const exists=current()
  const firstOutline=!exists&&mode==='redraw'
  const rotate=mode==='orbit'||image||firstOutline||mode==='auto'&&(/转|绕|旋/.test(text)||
    (!text&&insideFxLoop(session.current.actors[0].pos,stroke)))
  const launch=/飞|浮空|弹起|抬起/.test(text)&&!/不要|别让/.test(text)
  if(mode==='select'&&!el('show').checked)throw Error('请先显示特效')
  if(!exists&&!stroke.length)throw Error('请先圈出地面范围或旋转轨道')
  let p=exists?session.current:startInk(session.current,rotate,launch)
  let added=false
  if(exists&&launch&&!p.graph&&!p.skills[0].spin){
    const fresh=startInk({...p,skills:[]},false,true)
    p={...p,skills:[p.skills[0],fresh.skills[1]],graph:fresh.graph};added=true
  }
  const s=p.skills[0],ink=exists??emptyInk(s.id,p.actors[0].pos)
  const out=reviseFxStroke({skill:s,ink,fps:p.fps,frame,stroke,mode,text,
    selectedId:image||firstOutline?'outline':selected,sampled:outline?.points,image})
  if(mode==='select'){choose();el('text').value='';return}
  if(!stroke.length&&!Object.keys(out.patch).length&&!added)throw Error('请描述范围、转速、轮廓大小或蓄力时长')
  p=modify(p,s.id,out.patch)
  if(stroke.length&&!image){
    const part=out.selectedId==='outline'?'prop':out.selectedId==='orbit'?'spin':'area'
    const points=Array.from({length:Math.min(128,stroke.length)},(_,i)=>{
      const q=stroke[Math.round(i*(stroke.length-1)/Math.max(1,Math.min(127,stroke.length-1)))]
      const v=new T.Vector3(q.x,q.y,q.z).project(camera)
      return {x:T.MathUtils.clamp((v.x+1)/2,0,1),y:T.MathUtils.clamp((1-v.y)/2,0,1)}
    })
    p={...p,ink:[...(p.ink??[]).filter(a=>a.skillId!==s.id||a.part!==part),
      {skillId:s.id,time:frame/p.fps,part,strokes:[{points}]}]}
  }
  session.propose(p);next=out.ink;selected=out.selectedId
  if(!exists)frame=rotate?25:12
  el('text').value=''
  sync('候选 · '+(selected==='outline'?'光片轮廓':selected==='orbit'?'旋转轨道':'地面范围')+' · 可继续改或放弃')
}
function handle(f:()=>void){try{f()}catch(e){note(String(e))}}
function button(id:string,f:()=>void){el(id).onclick=()=>handle(f)}
const line:FxPoint[]=[]
let pointer=-1,mode:InkMode='auto'
function trace(e:PointerEvent){
  const rect=surface.getBoundingClientRect()
  const x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height
  const height=mode==='redraw'||mode==='select'||mode==='auto'&&selected==='outline'?bladeHeight:0
  const ray=new T.Raycaster()
  ray.setFromCamera(new T.Vector2(x*2-1,1-y*2),camera)
  const v=ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),-height),new T.Vector3())
  if(!v)return
  line.push({x:v.x,y:v.y,z:v.z})
  pen.lineTo(x*surface.width,y*surface.height);pen.stroke()
}
surface.onpointerdown=e=>{
  if(pointer!==-1||!e.isPrimary||old)return
  pause();mode=el('mode').value as InkMode
  line.length=0;pointer=e.pointerId
  surface.setPointerCapture(pointer)
  pen.strokeStyle='#fff0b5';pen.lineWidth=2;pen.beginPath()
  trace(e)
}
surface.onpointermove=e=>{
  if(e.pointerId===pointer){
    const events=e.getCoalescedEvents?.()??[]
    for(const sample of events.length?events:[e])trace(sample)
  }
}
function clear(){pointer=-1;pen.clearRect(0,0,surface.width,surface.height)}
surface.onpointercancel=clear
surface.onlostpointercapture=clear
surface.onpointerup=e=>{
  if(e.pointerId!==pointer)return
  trace(e);clear();handle(()=>apply(line,mode))
}
button('try',()=>apply([],'auto'))
el('text').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)el('try').click()}
button('pick',choose)
button('new',()=>{session.propose(emptyStage());next=undefined;selected=undefined;frame=0;el('mode').value='auto';sync('空工程预览')})
button('cancel',()=>{session.cancel();selected=undefined;next=undefined;el('mode').value='auto';sync('已还原到上次采用')})
button('ok',()=>{session.accept();base=next;next=undefined;sync('已采用，可继续画或保存')})
button('compare',()=>{pause();old=!old;state=setup();draw();el('compare').textContent=old?'看候选':'对比原版'})
el('tick').oninput=()=>{pause();draw(+el('tick').value)}
el('view').onchange=el('show').onchange=()=>draw()
button('step',()=>{pause();draw(frame+1)})
button('play',()=>{
  if(playing){pause();return}
  if(frame===90)frame=0
  const start=performance.now()-frame*1000/30
  playing=true;el('play').textContent='暂停'
  function run(now:number){
    if(!playing)return
    const n=Math.floor((now-start)*.03)
    if(n!==frame)draw(n)
    if(n>=90)pause();else requestAnimationFrame(run)
  }
  requestAnimationFrame(run)
})
function save(name:string,data:unknown){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4000)
}
button('save',()=>save('draw.ink.json',{project:session.accepted,ink:base}))
button('project',()=>save('draw.skillproject',session.accepted))
for(const key of ['open','image'])el(key).onchange=async()=>{
  const file=el(key).files?.[0],rev=session.revision
  if(!file)return
  try{
    if(key==='open'){
      const raw=JSON.parse(await file.text())
      const p=projectSchema.parse(raw.project),i=inkSchema.parse(raw.ink)
      if(p.skills[0]?.id!==i.node||p.skills[0].pattern!=='field'||p.fps!==30||p.actors.length!==3||
        p.actors.some((a,j)=>a.rig!==emptyStage().actors[j].rig))throw Error('请打开此页保存的整套文件')
      session.propose(p,rev);next=i;selected=undefined;frame=p.skills[0].spin?25:12
      el('mode').value='auto';sync('重开预览 · 可继续修改')
    }else{
      const img=await createImageBitmap(file,{resizeWidth:160})
      if(rev!==session.revision||img.height>480){img.close();throw Error('请使用横向单色轮廓图')}
      const c=document.createElement('canvas');c.width=160;c.height=img.height
      const ctx=c.getContext('2d')!;ctx.drawImage(img,0,0);img.close()
      const data=ctx.getImageData(0,0,160,c.height).data
      const upper:FxPoint[]=[],lower:FxPoint[]=[]
      for(let x=0;x<160;x+=2){
        const hits:number[]=[]
        for(let y=0;y<c.height;y++){
          const k=4*(y*160+x)
          if(data[k+3]>96&&data[k]+data[k+1]+data[k+2]<450)hits.push(y)
        }
        if(hits.length){upper.push({x:x/160,y:0,z:hits[0]/160});lower.push({x:x/160,y:0,z:hits.at(-1)!/160})}
      }
      if(upper.length<5)throw Error('请使用浅底深色轮廓图')
      apply([...upper,...lower.reverse(),upper[0]],'redraw',true)
    }
  }catch(e){note(String(e))}finally{el(key).value=''}
}
sync('先画一圈，可以先写意图再画。修改会叠在当前候选上。')
document.body.dataset.ready='yes'
