import {emptyProject,createSkill,Session,timeline,pt,type Project} from '../../sdk/document'
import {createRuntime} from '../../sdk/runtime'
import type {Point} from '../../sdk/model'
import {mountGesture,type Hit} from './index'
import {lens} from './camera'
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T
const initial=emptyProject()
initial.skills=[{...createSkill('流星','flight'),count:1,target:'ground'}]
initial.actors=initial.actors.slice(0,2)
initial.actors[1].pos=pt(2,-1.4)
let session=new Session(initial),angle=.18,frame=40,effects=true,running=false
const runtime=await createRuntime()
const stage=el('stage'),scrub=el<HTMLInputElement>('scrub')
function camera(){return lens(stage.clientWidth,stage.clientHeight,angle)}
const socket=(p:Project)=>({...p.actors[0].pos,x:p.actors[0].pos.x+.56*p.actors[0].height/1.7,y:1.35*p.actors[0].height/1.7})
function sample(p:Project){return runtime.sample(p.skills[0],p.actors,frame/p.fps,socket(p),p.aim)}
function draw(canvas:HTMLCanvasElement,p:Project){
  const w=canvas.width=canvas.clientWidth,h=canvas.height=canvas.clientHeight
  const project=lens(w,h,angle).projectPoint,c=canvas.getContext('2d')!
  c.fillStyle='#27454d';c.fillRect(0,0,w,h)
  function line(points:Point[],color:string,width:number,fill=false){
    c.beginPath();points.forEach((v,i)=>{const q=project(v);if(q)c[i?'lineTo':'moveTo'](q.x,q.y)})
    c.strokeStyle=color;c.lineWidth=width;c.lineCap='round';c.stroke()
    if(fill){c.fillStyle=color;c.fill()}
  }
  function dot(v:Point,r:number,color:string){const q=project(v);if(q){c.fillStyle=color;c.beginPath();c.arc(q.x,q.y,r,0,7);c.fill()}}
  for(let i=-5;i<=5;i++){line([pt(i,-5),pt(i,5)],'#36585b',1);line([pt(-5,i),pt(5,i)],'#36585b',1)}
  const s=p.skills[0],t=frame/p.fps
  line(Array.from({length:65},(_,i)=>pt(p.aim.x+s.area*Math.cos(i*Math.PI/32),p.aim.z+s.area*Math.sin(i*Math.PI/32))),'#d8ba76',1.5)
  dot(p.aim,4,'#ffd780')
  p.actors.forEach((a,i)=>{
    const scale=a.height/1.7,at=(x:number,y:number)=>({x:a.pos.x+x*scale,y:y*scale,z:a.pos.z})
    const color=i?'#c48672':'#9fc9b3', reach=i?0:Math.max(0,1-Math.abs(t-s.release)/.65)
    line([at(-.14,.03),at(-.11,.48),at(0,.88),at(.19,.48),at(.25,.03)],color,5)
    line([at(-.15,1.39),at(.15,1.39),at(.10,.87),at(-.12,.87),at(-.15,1.39)],color,2,true)
    line([at(-.14,1.36),at(-.21,1.09),at(-.24,.94)],color,4)
    line([at(.14,1.36),at(.22+.16*reach,1.13+.15*reach),at(.25+.31*reach,1.02+.33*reach)],color,4)
    const top=project(at(0,1.7))!,neck=project(at(0,1.48))!
    dot(at(0,1.59),Math.hypot(top.x-neck.x,top.y-neck.y)/2,color)
  })
  if(effects){const f=sample(p)
    for(const shot of [...f.shots,...(f.tails??[])]){line(shot.trail,s.accent,2);if(f.shots.includes(shot))dot(shot.pos,5,s.color)}
    for(const hit of f.contacts)if(t-hit.time<.28)dot(hit.pos,8,s.accent)
  }
}
function render(){
  const p=session.current;scrub.max=String(Math.ceil(timeline(p.skills[0],p.actors,p.aim,socket(p)).span*p.fps))
  scrub.value=String(frame);el('frame').textContent=String(frame)
  draw(el('before'),session.accepted);draw(el('after'),p)
}
let dispose=()=>{}
function mount(){
  dispose=mountGesture(stage,{
    get project(){return session.accepted},get activeId(){return session.accepted.skills[0].id},get frame(){return frame},
    projectPoint:p=>camera().projectPoint(p),unprojectGround:p=>camera().unprojectGround(p),
    geometry:()=>({origin:socket(session.accepted),goal:session.accepted.aim,center:session.accepted.aim}),
    hits:()=>[...session.accepted.actors.map((a,i):Hit=>({kind:'actor',label:(i?'目标 ':'施法者 ')+a.id,actorId:a.id,point:{...a.pos,y:a.height*.65}})),
      ...sample(session.accepted).shots.map((s):Hit=>({kind:'shot',label:'出手物 '+s.id,point:s.pos}))],
    requestPreview:(p,_,f)=>{running=false;frame=f;session.propose(p);render()},
    cancel:()=>{session.cancel();render()},onCommit:()=>{session.accept();render()}
  })
}
mount();render();new ResizeObserver(render).observe(stage)
el('rotate').onclick=()=>{angle+=Math.PI;render()}
el('fx').onclick=()=>{effects=!effects;render()}
el('swap').onclick=()=>{dispose();const p=structuredClone(session.accepted);[p.actors[0].pos,p.actors[1].pos]=[p.actors[1].pos,p.actors[0].pos];session.propose(p);session.accept();mount();render()}
el('undo').onclick=()=>{dispose();session.undo();mount();render()}
scrub.oninput=()=>{running=false;frame=Number(scrub.value);render()}
el('play').onclick=()=>{running=!running;if(!running)return
  const start=performance.now();frame=0
  function tick(now:number){if(!running)return;frame=Math.min(+scrub.max,Math.floor((now-start)*session.current.fps/1000));render()
    if(frame<+scrub.max)requestAnimationFrame(tick);else running=false}
  requestAnimationFrame(tick)}
el('save').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(session.accepted,null,2)]));const a=document.createElement('a');a.href=url;a.download='gesture.skillproject';a.click();setTimeout(()=>URL.revokeObjectURL(url),500)}
el<HTMLInputElement>('open').onchange=async e=>{try{const file=(e.target as HTMLInputElement).files?.[0];if(!file)return
  const next=new Session(JSON.parse(await file.text()));if(!next.current.skills.length)throw Error('请打开含技能的工程')
  dispose();session=next;running=false;frame=0;mount();render()}catch(e){alert(String(e))}}
