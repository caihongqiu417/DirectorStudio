import {Session,emptyProject,modify,pt,type Project} from '../../sdk/document'
import {createRuntime} from '../../sdk/runtime'
import type {Point} from '../../sdk/model'
import {proposeContour,type ContourLayer,type PlanePoint} from '../brush/contours'
import {inkHit} from './ink-select'
import {mountInk,type InkContext,type InkTool} from './ink'
import {inkCandidate,readWork,type InkWork} from './ink-author'
import {compileInk} from './ink-playback'
import {lens} from './camera'

const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T
const runtime=await createRuntime()
const left=el<HTMLCanvasElement>('left'),right=el<HTMLCanvasElement>('right')
const words=el<HTMLInputElement>('words'),nodes=el<HTMLSelectElement>('nodes'),tool=el<HTMLSelectElement>('tool')
const scrub=el<HTMLInputElement>('frame'),note=el('note')
const base=emptyProject()
base.actors[0].pos=pt(-2,0);base.actors[1].pos=pt(.25,0);base.actors[2].pos=pt(2.45,.25)
let session=new Session(base)
let accepted:InkWork={format:'gesture/work@1',project:session.accepted,contours:{format:'skillstudio/contours@1',layers:[]}}
let current=accepted,selected='',angle=.12,playing=0,frame=0,version=0
const cache=new WeakMap<InkWork,ReturnType<typeof compileInk>>()
const projection=(canvas:HTMLCanvasElement)=>lens(canvas.clientWidth,canvas.clientHeight,angle,46)
function transform(l:ContourLayer,p:PlanePoint,project:Project,inverse=false):PlanePoint{
  if(l.kind!=='prop')return p
  const a=project.actors[0].pos,r=l.spin*frame/project.fps*(inverse?-1:1)
  const x=p[0]-(inverse?a.x:0),z=p[1]-(inverse?a.z:0)
  return [Math.cos(r)*x+Math.sin(r)*z+(inverse?0:a.x),-Math.sin(r)*x+Math.cos(r)*z+(inverse?0:a.z)]
}
function displayLoop(l:ContourLayer,work:InkWork,canvas:HTMLCanvasElement){
  const cam=projection(canvas)
  return l.outline.map(p=>{const [x,z]=transform(l,p,work.project);const q=cam.projectPoint({x,z,y:l.kind==='prop'?1.02:0})
    return q?[q.x,q.y] as PlanePoint:null}).filter((p):p is PlanePoint=>p!==null)
}
function draw(canvas:HTMLCanvasElement,work:InkWork){
  const p=work.project,t=frame/p.fps,cam=projection(canvas)
  const w=canvas.width=canvas.clientWidth,h=canvas.height=canvas.clientHeight,c=canvas.getContext('2d')!
  const sequences=cache.get(work)??compileInk(work,runtime);cache.set(work,sequences)
  const samples=sequences.map(s=>s.sample(t))
  const pixel=(v:Point):PlanePoint=>{const q=cam.projectPoint(v);return q?[q.x,q.y]:[-1000,-1000]}
  function path(ps:PlanePoint[],color:string,width=1,fill=''){
    if(!ps.length)return
    c.beginPath();c.moveTo(...ps[0]);for(const q of ps.slice(1))c.lineTo(...q)
    if(fill){c.closePath();c.fillStyle=fill;c.fill()}
    c.strokeStyle=color;c.lineWidth=width;c.stroke()
  }
  const onGround=(coords:PlanePoint[])=>coords.map(([x,z])=>pixel(pt(x,z)))
  c.fillStyle='#263e44';c.fillRect(0,0,w,h)
  for(let i=-6;i<=6;i++){path(onGround([[i,-6],[i,6]]),'#365359');path(onGround([[-6,i],[6,i]]),'#365359')}
  work.contours.layers.filter(l=>l.kind==='field').forEach(l=>{
    const s=p.skills.find(s=>s.id===l.id)!
    const lit=t<=s.release
    path(displayLoop(l,work,canvas),l.id===selected?'#fbd492':'#84daca',2,lit?'#4a867b':'#345959')
  })
  for(const l of work.contours.layers.filter(l=>l.kind==='stroke'))path(displayLoop(l,work,canvas),l.id===selected?'#ffd68b':'#8bdcdd',3)
  const raised:number[]=[]
  for(let i=0;i<p.actors.length;i++){
    const a=p.actors[i],lift=Math.max(0,...samples.map(f=>f.motion.find(m=>m.target===a.id)?.pos.y??0))
    if(lift>.001)raised.push(a.id)
    const ground=pixel(a.pos),ankle=pixel({...a.pos,y:lift}),top=pixel({...a.pos,y:lift+a.height})
    const size=Math.max(10,Math.hypot(top[0]-ankle[0],top[1]-ankle[1])),x=ankle[0],y=ankle[1]
    const coat=i?'#ab755c':'#80b6ac',skin='#dfbb97',leg='#182f39'
    c.fillStyle='#20323c';c.beginPath();c.ellipse(...ground,9,3,0,0,7);c.fill()
    const body=(qs:PlanePoint[])=>qs.map(([dx,dy])=>[x+dx*size,y-dy*size] as PlanePoint)
    path(body([[-.1,.01],[-.07,.26],[-.06,.51]]),leg,size*.068)
    path(body([[.13,.01],[.09,.25],[.06,.52]]),leg,size*.068)
    path(body([[-.13,.79],[.1,.82],[.085,.62],[.16,.43],[-.12,.45],[-.07,.60]]),coat,1,coat)
    path(body([[-.10,.77],[-.19,.63],[-.16,.53]]),skin,size*.04)
    path(body([[.10,.77],[.19,.66],[.21,.60]]),skin,size*.04)
    const head=body([[0,.916]])[0];c.beginPath();c.ellipse(...head,size*.057,size*.08,0,0,7);c.fillStyle=skin;c.fill()
    c.beginPath();c.ellipse(head[0],head[1]-size*.035,size*.058,size*.045,-.3,Math.PI,2*Math.PI);c.fillStyle=leg;c.fill()
    c.fillStyle='#e1e9df';c.font='12px system-ui';c.fillText(i?'目标 '+a.id:'施法者',top[0]-15,top[1]-7)
    c.beginPath();c.arc(...ground,2.5,0,7);c.fillStyle='#e6c998';c.fill()
  }
  for(const l of work.contours.layers.filter(l=>l.kind==='prop')){
    const a=p.actors[0].pos
    const circle=Array.from({length:65},(_,i):PlanePoint=>[a.x+l.radius*Math.cos(i*Math.PI/32),a.z+l.radius*Math.sin(i*Math.PI/32)])
    path(onGround(circle),'#b19c78',1)
    path(displayLoop(l,work,canvas),l.id===selected?'#f9d196':'#a8d6de',2,'#78afbc')
  }
  return raised
}
function render(){
  draw(left,accepted);const ids=draw(right,current)
  el('affected').textContent=ids.length?'离地 · '+ids.join('、'):'全部着地'
  el('frameNo').textContent=frame+' / '+current.project.fps+' fps';scrub.value=String(frame)
}
function sync(){
  nodes.replaceChildren(new Option('未选中',''))
  for(const l of current.contours.layers)nodes.add(new Option(current.project.skills.find(s=>s.id===l.id)!.name,l.id))
  if(!current.contours.layers.some(l=>l.id===selected))selected=''
  nodes.value=selected
  const picked=current.contours.layers.find(l=>l.id===selected)
  el('parameters').hidden=picked?.kind!=='prop'
  if(picked?.kind==='prop'){
    el<HTMLInputElement>('spin').value=String(picked.spin)
    el<HTMLInputElement>('radius').value=String(picked.radius)
  }
  el<HTMLButtonElement>('accept').disabled=el<HTMLButtonElement>('cancel').disabled=current===accepted
  render()
}
function preview(next:InkWork,id:string){
  session.propose(next.project)
  current={...next,project:session.current};selected=id;version++;words.value=''
  sync();note.textContent='第 '+frame+' 帧预览，可在这版上继续圈改'
}
function stop(){cancelAnimationFrame(playing);playing=0}
function context():InkContext{
  stop()
  return {project:current.project,nodeId:selected,frame,revision:version,text:words.value,tool:tool.value as InkTool}
}
mountInk(el('ink'),el('image'),el('applyWords'),{
  context,
  projection(ctx){
    const cam=projection(right),old=current.contours.layers.find(l=>l.id===ctx.nodeId)
    const l=ctx.tool==='edge'||ctx.tool==='reshape'?old:ctx.tool==='prop'?{kind:'prop',spin:2.4} as ContourLayer:undefined
    return ([x,y])=>{const q=cam.unprojectGround({x,y},l?.kind==='prop'?1.02:0)
      return !q?null:l?transform(l,[q.x,q.z],ctx.project,true):[q.x,q.z]}
  },
  select(ps){
    const layers=current.contours.layers.filter(l=>inkHit(ps,displayLoop(l,current,right),l.kind!=='stroke'))
    if(layers.length!==1){note.textContent=layers.length?'圈中了多个对象，请从当前节点中选择':'没有圈中对象';return}
    selected=layers[0].id;tool.value='reshape';version++;sync();note.textContent='已圈选，直接重画或切换到画线改边'
  },
  preview(input){const result=inkCandidate(current,input);preview(result.work,result.id);if(input.source!=='text')tool.value='reshape'},
  error:message=>{note.textContent=message}
},{enabled:el('tap'),finish:el('finishStroke')})
el('accept').onclick=()=>{session.accept();accepted=current={...current,project:session.accepted};version++;sync()}
el('cancel').onclick=()=>{session.cancel();current=accepted;version++;sync();note.textContent='已恢复上次采用的作品'}
el('applyParams').onclick=()=>{try{
  const radius=el<HTMLInputElement>('radius').valueAsNumber,spin=el<HTMLInputElement>('spin').valueAsNumber
  const project=modify(current.project,selected,{area:radius})
  const contours=proposeContour(current.contours,{id:selected,type:'parameters',values:{radius,spin}}).document
  preview({...current,project,contours},selected)
}catch(e){note.textContent=String(e)}}
el('angle').onclick=()=>{stop();angle+=Math.PI;version++;render()}
nodes.onchange=()=>{stop();selected=nodes.value;version++;render()};tool.onchange=()=>{stop();version++}
scrub.oninput=()=>{stop();frame=+scrub.value;version++;render()}
el('play').onclick=()=>{stop();const start=performance.now();function tick(){frame=Math.min(120,Math.floor((performance.now()-start)*current.project.fps/1000))
  render();if(frame<120)playing=requestAnimationFrame(tick)}tick()}
el('save').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(accepted,null,2)]));const a=document.createElement('a')
 a.href=url;a.download='手绘作品.gesture.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
el<HTMLInputElement>('open').onchange=async e=>{const input=e.target as HTMLInputElement,file=input.files?.[0];if(!file)return
 try{const work=readWork(JSON.parse(await file.text()));stop();session=new Session(work.project);accepted=current={...work,project:session.accepted}
  frame=0;version++;selected=current.contours.layers.at(-1)?.id??'';words.value='';sync();note.textContent='已重新打开'}
 catch(e){note.textContent=String(e)}finally{input.value=''}}
sync()
