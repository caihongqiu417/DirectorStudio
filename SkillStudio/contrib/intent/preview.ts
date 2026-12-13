import {emptyProject,Session,pt,type Project} from '../../sdk/document.js'
import {graphRoot} from '../../sdk/board.js'
import {createRuntime} from '../../sdk/runtime.js'
import {buildSequence} from '../../sdk/kit.js'
import {plan,type FrameInk,type InkStroke,type VisibleBlade} from './index.js'
import type {XY} from './drawing.js'


const el=<T extends HTMLElement>(s:string)=>document.getElementById(s) as T
const stage=el<HTMLCanvasElement>('stage'),g=stage.getContext('2d')!
const maskCanvas=document.createElement('canvas');maskCanvas.width=stage.width;maskCanvas.height=stage.height
const mask=maskCanvas.getContext('2d',{willReadFrequently:true})!
let pickId=0
const text=el<HTMLInputElement>('text'),scrub=el<HTMLInputElement>('scrub'),nodes=el<HTMLSelectElement>('nodes')
const note=(s:string)=>{el('note').textContent=s}
const runtime=await createRuntime()
function blank(){
  const p=emptyProject()
  p.actors[0].pos=pt(0,0);p.actors[1].pos=pt(1.65,.35);p.actors[2].pos=pt(-3.7,-.9)
  return p
}
let session=new Session(blank()),id:string|null=null,frame=0,angle=0,effects=true,playing=false
let strokes:InkStroke[]=[],drag:InkStroke|undefined,blades:VisibleBlade[]=[],actorHits:NonNullable<FrameInk['actors']>=[]
let paperPoints:XY[]|undefined,allPaperPoints:XY[]=[]
let checkpoints:{project:Project;id:string|null;pending:boolean}[]=[]
let cached:Project|undefined,rootKey='',seq:ReturnType<typeof buildSequence>|undefined
const time=()=>frame/session.current.fps
function toScreen(x:number,z:number,y=0):XY{
  return {x:450+50*(x*Math.cos(angle)-z*Math.sin(angle)),y:238+24*(x*Math.sin(angle)+z*Math.cos(angle))-47*y}
}
function ground(q:XY):XY{
  const x=(q.x-450)/50,z=(q.y-238)/24
  return {x:x*Math.cos(angle)+z*Math.sin(angle),y:z*Math.cos(angle)-x*Math.sin(angle)}
}
function path(points:XY[],color:string,width:number,fill?:string){
  g.beginPath();points.forEach((p,i)=>i?g.lineTo(p.x,p.y):g.moveTo(p.x,p.y))
  if(fill){g.closePath();g.fillStyle=fill;g.fill()}
  g.strokeStyle=color;g.lineWidth=width;g.lineJoin='round';g.lineCap='round';g.stroke()
  if(pickId){
    mask.beginPath();points.forEach((p,i)=>i?mask.lineTo(p.x,p.y):mask.moveTo(p.x,p.y))
    mask.fillStyle=mask.strokeStyle=pickId===2?'#ffffff':'#000000'
    if(fill){mask.closePath();mask.fill()}
    mask.lineWidth=width;mask.lineJoin='round';mask.lineCap='round';mask.stroke()
  }
}
function disc(p:XY,r:number,color:string){
  g.fillStyle=color;g.beginPath();g.arc(p.x,p.y,r,0,2*Math.PI);g.fill()
  if(pickId){mask.fillStyle='#000';mask.beginPath();mask.arc(p.x,p.y,r,0,2*Math.PI);mask.fill()}
}
function render(){
  const p=session.current,root=id&&p.skills.some(s=>s.id===id)?graphRoot(p,id):p.skills[0]?.id
  if(p!==cached||root!==rootKey){
    cached=p;rootKey=root??''
    seq=root?buildSequence(runtime,p.skills,root,p.actors,(_s,_t,actors)=>({origins:[{...actors[0].pos,y:1}],aim:p.aim}),p.graph?.edges,p.graph?.behaviors):undefined
    nodes.replaceChildren(...p.skills.map(s=>new Option(s.name,s.id)))
    if(id)nodes.value=id
    scrub.max=String(Math.ceil((seq?.span??3)*p.fps))
  }
  frame=Math.min(frame,+scrub.max);scrub.value=String(frame);el('frame').textContent=frame+' / '+p.fps+' fps'
  const t=time(),current=seq?.sample(t),caster=current?.motion[0]?.pos??p.actors[0].pos
  const skill=p.skills.find(s=>s.id===root),spin=skill?(skill.spin??0):0
  if(spin)el('frame').textContent+=' · '+spin.toFixed(2)+' 圈/秒'
  const active=!!skill&&spin>0&&t>=skill.release&&t<skill.release+skill.duration
  const heading=(active?(t-skill!.release)*spin*2*Math.PI:0)
  const bg=g.createLinearGradient(0,0,0,410);bg.addColorStop(0,'#1c323a');bg.addColorStop(1,'#46625d')
  g.fillStyle=bg;g.fillRect(0,0,900,410)
  for(let i=-11;i<=11;i++){
    path([toScreen(i,-11),toScreen(i,11)],'#506662',1)
    path([toScreen(-11,i),toScreen(11,i)],'#506662',1)
  }
  if(skill?.pattern==='field'&&effects&&(t>=skill.release||skill.showRange)){
    const circle=Array.from({length:97},(_,i)=>toScreen(caster.x+Math.cos(i*Math.PI/48)*skill.area,caster.z+Math.sin(i*Math.PI/48)*skill.area))
    path(circle,t<skill.release?'#f7cc82':'#7fb3a5',2,t<skill.release?'#ffd28325':'#c7e5cc10')
  }
  blades=[];actorHits=[];mask.clearRect(0,0,900,410)
  const poses=p.actors.map((a,i)=>({actor:a,pos:current?.motion[i]?.pos??a.pos,index:i})).sort((a,b)=>toScreen(a.pos.x,a.pos.z).y-toScreen(b.pos.x,b.pos.z).y)
  for(const {actor,pos,index} of poses){
    const foot=toScreen(pos.x,pos.z,pos.y),shadow=toScreen(pos.x,pos.z),h=actor.height*47,team=index?'#cf8e78':'#8ecab8'
    const turn=index?0:heading+angle
    const at=(x:number,y:number)=>({x:foot.x+x*h*Math.cos(turn),y:foot.y+x*h*.48*Math.sin(turn)-y*h})
    g.fillStyle='#19323988';g.beginPath();g.ellipse(shadow.x,shadow.y,actor.radius*50,actor.radius*24,0,0,7);g.fill()
    pickId=1
    const crouch=index||!skill||skill.action!=='gather'?0:.1*Math.min(1,t/skill.release)*(t<skill.release?1:0)
    path([at(-.16,.02),at(-.11,.25),at(-.07,.49-crouch),at(.07,.49-crouch),at(.13,.26),at(.19,.02)],'#253844',8)
    path([at(-.14,.8-crouch),at(.14,.8-crouch),at(.07,.49-crouch),at(-.11,.47-crouch)],'#31474e',2,team)
    path([at(-.13,.78-crouch),at(-.21,.64-crouch),at(-.15,.53-crouch)],team,5)
    const hand=at(.24,.7-crouch),head=at(0,.91-crouch)
    path([at(.13,.78-crouch),at(.18,.63-crouch),hand],team,6)
    disc(head,h*.065,'#dec2a0');path([at(-.065,.92-crouch),at(0,.975-crouch),at(.055,.95-crouch)],'#293e44',5)
    actorHits.push({id:actor.id,pixel:at(0,.6-crouch)})
    if(!index&&skill?.prop==='blade'){
      const scale=active?(skill.propScale??1):1
      const vx=Math.cos(heading+angle)*55,vy=Math.sin(heading+angle)*25-8
      const tip={x:hand.x+vx*scale,y:hand.y+vy*scale},len=Math.hypot(vx,vy)
      const n={x:-vy/len*4,y:vx/len*4}
      pickId=2
      path([{x:hand.x+n.x,y:hand.y+n.y},tip,{x:hand.x-n.x,y:hand.y-n.y}],'#e8c981',1.5,'#b9dfd8')
      path([{x:hand.x-2*n.x,y:hand.y-2*n.y},{x:hand.x+2*n.x,y:hand.y+2*n.y}],'#d9ac64',3)
      if(active)blades.push({nodeId:skill.id,actorId:actor.id,phase:'spin',castStart:0,grip:hand,tip,scale})
    }
    pickId=0
    g.fillStyle='#dce8da';g.font='13px sans-serif';g.fillText(index?'对手 '+actor.id:'施法者',shadow.x-17,shadow.y+20)
  }
  blades=blades.filter(b=>{
    const x=Math.round((b.grip.x+b.tip.x)/2),y=Math.round((b.grip.y+b.tip.y)/2)
    return x>=0&&x<900&&y>=0&&y<410&&mask.getImageData(x,y,1,1).data[0]>127
  })
  for(const s of [...strokes,...drag?[drag]:[]])path(s.pixels,'#ffe290',3)
  stage.dataset.pose=JSON.stringify({frame,heights:p.actors.map((_,i)=>current?.motion[i]?.pos.y??0),blades,targets:seq?.casts.flatMap(c=>c.behavior?.kind==='launch'?c.targets??[]:[])??[]})
  el<HTMLButtonElement>('accept').disabled=el<HTMLButtonElement>('cancel').disabled=!session.pending
  el<HTMLButtonElement>('save').disabled=session.pending
}
function resetInk(){playing=false;strokes=[];drag=undefined;paperPoints=undefined;allPaperPoints=[];el('paperPanel').hidden=true}
const pixel=(e:PointerEvent)=>{const b=stage.getBoundingClientRect();return {x:(e.clientX-b.left)*900/b.width,y:(e.clientY-b.top)*410/b.height}}
stage.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return
  playing=false
  if(strokes.length>=48){note('这张草图笔迹较多，可以先预览。');return}
  if(paperPoints){paperPoints=undefined;el('paperPanel').hidden=true}
  stage.setPointerCapture(e.pointerId);const q=pixel(e);drag={pixels:[q],ground:[ground(q)]};render()
}
stage.onpointermove=e=>{if(drag&&stage.hasPointerCapture(e.pointerId)&&drag.pixels.length<4095){const q=pixel(e);drag.pixels.push(q);drag.ground!.push(ground(q));render()}}
stage.onpointerup=e=>{if(drag&&stage.hasPointerCapture(e.pointerId)){const q=pixel(e);drag.pixels.push(q);drag.ground!.push(ground(q));strokes.push(drag);drag=undefined;render()}}
stage.onpointercancel=()=>{drag=undefined;render()}
async function preview(){
  playing=false
  const original=session.current,revision=session.revision,focus=id,at=frame
  const drawn=strokes.slice()
  const pos=seq?.sample(time()).motion[0].pos??original.actors[0].pos
  const result=await plan({project:original,activeId:id,selectedIds:id?[id]:[],text:text.value,time:time(),revision,
    drawing:{revision,frame,activeId:id,selectedIds:id?[id]:[],center:{x:pos.x,y:pos.z},strokes:drawn,blades,actors:actorHits,paper:paperPoints}})
  if(at!==frame||focus!==id||session.revision!==revision){note('画面已变化，请重新预览。');return}
  if(result.unresolved.length){note(result.unresolved.join(' '));return}
  checkpoints.push({project:original,id,pending:session.pending})
  session.propose(result.project,revision);id=result.selectedId;resetInk();text.value='';note(result.summary);render()
}
el('apply').onclick=preview;text.onkeydown=e=>{if(e.key==='Enter')void preview()}
el('accept').onclick=()=>{session.accept();checkpoints=[];resetInk();note('已采用');render()}
el('cancel').onclick=()=>{const old=checkpoints.pop();session.cancel();if(old?.pending)session.propose(old.project);id=old?.id??null;resetInk();note('回到上一轮预览');render()}
function open(p:Project){session=new Session(p);id=p.skills[0]?.id??null;frame=0;checkpoints=[];angle=0;effects=true;resetInk();text.value='';render()}
el('new').onclick=()=>{open(blank());note('围着角色画一个圈，再点预览。')}
el('clear').onclick=()=>{resetInk();render();note('笔迹已清除')}
nodes.onchange=()=>{resetInk();id=nodes.value;render()}
scrub.oninput=()=>{resetInk();frame=Number(scrub.value);render()}
el('reverse').onclick=()=>{resetInk();angle+=Math.PI;render()}
el('fx').onclick=()=>{resetInk();effects=!effects;render()}
el('swap').onclick=()=>{
  if(session.pending){note('请先采用或取消当前预览');return}
  const p=structuredClone(session.current);[p.actors[0].pos,p.actors[1].pos]=[p.actors[1].pos,p.actors[0].pos]
  session.propose(p);session.accept();resetInk();render()
}
el('play').onclick=()=>{
  if(playing){playing=false;return}
  resetInk();playing=true;const start=performance.now();frame=0
  function tick(now:number){if(!playing)return;frame=Math.min(+scrub.max,Math.floor((now-start)*session.current.fps/1000));render();if(frame<+scrub.max)requestAnimationFrame(tick);else playing=false}
  requestAnimationFrame(tick)
}
el('save').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(session.accepted,null,2)]));a.download='画面追改.skillproject';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
const file=el<HTMLInputElement>('open')
file.onchange=async()=>{try{if(file.files?.[0]){open(JSON.parse(await file.files[0].text()));note('工程已重开')}}catch{note('这个工程无法读取')}file.value=''}
el('protocol').textContent='独立预览 · 当前 SDK'
const inputImage=el<HTMLInputElement>('image')
const sheet=el<HTMLCanvasElement>('paper'),sheetCtx=sheet.getContext('2d')!
let sheetSource:HTMLCanvasElement|undefined,crop:XY[]=[]
function paperPixel(e:PointerEvent){const box=sheet.getBoundingClientRect();return {x:(e.clientX-box.left)*900/box.width,y:(e.clientY-box.top)*410/box.height}}
sheet.onpointerdown=e=>{crop=[paperPixel(e)];sheet.setPointerCapture(e.pointerId)}
sheet.onpointermove=e=>{
  if(!sheet.hasPointerCapture(e.pointerId)||!sheetSource)return
  crop.push(paperPixel(e));sheetCtx.drawImage(sheetSource,0,0,450,205);sheetCtx.beginPath()
  crop.forEach((q,i)=>i?sheetCtx.lineTo(q.x/2,q.y/2):sheetCtx.moveTo(q.x/2,q.y/2))
  sheetCtx.strokeStyle='#d77630';sheetCtx.stroke()
}
sheet.onpointerup=e=>{
  crop.push(paperPixel(e));sheetCtx.closePath()
  paperPoints=crop.length<4?allPaperPoints:allPaperPoints.filter(q=>sheetCtx.isPointInPath(q.x/2,q.y/2))
  note('已选择草图中的笔迹，可以预览。')
}
inputImage.onchange=async()=>{
  const file=inputImage.files?.[0];inputImage.value=''
  if(!file)return
  const revision=session.revision,at=frame,focus=id,view=angle
  playing=false
  try{
    const bmp=await createImageBitmap(file)
    const c=document.createElement('canvas');c.width=900;c.height=410
    const ctx=c.getContext('2d')!
    ctx.fillStyle='white';ctx.fillRect(0,0,900,410)
    const scale=Math.min(900/bmp.width,410/bmp.height)
    ctx.drawImage(bmp,(900-bmp.width*scale)/2,(410-bmp.height*scale)/2,bmp.width*scale,bmp.height*scale);bmp.close()
    const data=ctx.getImageData(0,0,900,410).data
    const pixels:XY[]=[]
    for(let y=0;y<410;y+=2)for(let x=0;x<900;x+=2){
      const i=(y*900+x)*4
      if(data[i]+data[i+1]+data[i+2]<430)pixels.push({x,y})
    }
    if(pixels.length<12||pixels.length>80000)throw Error('没有读到清楚的线条，请试试浅底深色的草图。')
    if(at!==frame||revision!==session.revision||focus!==id||view!==angle)throw Error('画面已变化，请重选草图。')
    if(!el<HTMLInputElement>('aligned').checked){
      strokes=[];allPaperPoints=pixels;paperPoints=pixels;sheetSource=c
      sheetCtx.drawImage(c,0,0,450,205);el('paperPanel').hidden=false
      render();note('已读入原图。可以直接预览，或圈出这次要用的部分。');return
    }
    const cx=pixels.reduce((n,p)=>n+p.x,0)/pixels.length,cy=pixels.reduce((n,p)=>n+p.y,0)/pixels.length
    const groups:XY[][]=Array.from({length:48},()=>[])
    for(const q of pixels)groups[Math.floor((Math.atan2(q.y-cy,q.x-cx)+Math.PI)*48/(2*Math.PI))%48].push(q)
    if(groups.some(list=>!list.length))throw Error('草图没有画出闭合的圈。')
    const points=groups.map(list=>{
      const radii=list.map(q=>Math.hypot(q.x-cx,q.y-cy))
      if(Math.max(...radii)-Math.min(...radii)>Math.max(...radii)*.35)throw Error('这张草图不止一道圆圈轮廓。')
      return {x:list.reduce((v,p)=>v+p.x,0)/list.length,y:list.reduce((v,p)=>v+p.y,0)/list.length}
    })
    points.push(points[0])
    if(at!==frame||revision!==session.revision||focus!==id||view!==angle)throw Error('画面已变化，请重选草图。')
    strokes=[{pixels:points,ground:points.map(ground)}];render();note('草图已叠在当前画面，可以预览。')
  }catch(e){note(e instanceof Error?e.message:'无法读取草图')}
}
render()
