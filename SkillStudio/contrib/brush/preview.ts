import {createStage} from './stage'
import * as T from 'three'
import {compileBrush,createBrushView,type BrushInput} from './index'
import samples from './samples.json'
const el=<E extends HTMLElement>(id:string)=>document.getElementById(id) as E
const canvas=el<HTMLCanvasElement>('screen'),pad=el<HTMLCanvasElement>('pad'),ctx=pad.getContext('2d')!
const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true})
renderer.setClearColor(0x172630)
const scene=new T.Scene(),grid=new T.GridHelper(8,16,0x42605d,0x273e43)
scene.add(grid)
const view=createBrushView(scene),cam=new T.PerspectiveCamera(34,640/360,.01,50)
const frame=el<HTMLInputElement>('frame'),source=el<HTMLTextAreaElement>('source'),color=el<HTMLInputElement>('color'),beats=el<HTMLInputElement>('beats'),camera=el<HTMLSelectElement>('camera')
let stageActors:Awaited<ReturnType<typeof createStage>>|undefined
let showEffect=true
let accepted:BrushInput=samples[0] as BrushInput,recipe=compileBrush(accepted),moved=false,playing=false,start=0
function stage(input:BrushInput){
 recipe=compileBrush(input)
 source.value=JSON.stringify(input,null,2);color.value=input.color;beats.value=input.rhythm.join(',')
 frame.max=String(Math.ceil(recipe.end*30));frame.value='4';playing=false
 ctx.clearRect(0,0,pad.width,pad.height);ctx.strokeStyle=input.color;ctx.beginPath()
 for(let i=0;i<=96;i++){const p=recipe.curve.getPoint(i);ctx[i?'lineTo':'moveTo'](160+100*p.x/recipe.settings.size,70-100*p.y/recipe.settings.size)}
 ctx.stroke();draw()
}
function draw(){
 const pos=[[0,1.7,4],[1.7,1.8,-3.7],[3.7,2,.5]][camera.selectedIndex]
 cam.position.set(pos[0],pos[1],pos[2]);cam.lookAt(0,1,0)
 stageActors?.sample(Number(frame.value)/30,moved)
 const stats=view.sample(recipe,showEffect?Number(frame.value)/30:-1,{origin:{x:moved?.6:0,y:1,z:0},yaw:moved?.7:0})
 renderer.render(scene,cam)
 el('status').textContent='第 '+frame.value+' 帧 · '+stats.particles+' 个粒子 · 效果绘制 '+(stageActors?stats.drawCalls:renderer.info.render.calls-1)+' 次'
}
function attempt(f:()=>void){try{f()}catch(e){el('status').textContent=String(e)}}
el('try').onclick=()=>attempt(()=>stage({...JSON.parse(source.value),color:color.value,rhythm:beats.value.split(',').map(Number)}))
el('accept').onclick=()=>{accepted=structuredClone(recipe.settings);stageActors?.accept(accepted);el('status').textContent='已采用'}
el('cancel').onclick=()=>stage(accepted)
el<HTMLSelectElement>('example').onchange=e=>stage(samples[(e.target as HTMLSelectElement).selectedIndex] as BrushInput)
el('move').onclick=()=>{moved=!moved;draw()}
camera.onchange=draw;frame.oninput=()=>{playing=false;draw()}
el('play').onclick=()=>{playing=!playing;start=performance.now()-Number(frame.value)/30*1000}
function tick(now:number){if(playing){frame.value=String(Math.floor((now-start)*.03)%(Number(frame.max)+1));draw()}requestAnimationFrame(tick)}
let stroke:[number,number][]=[]
function point(e:PointerEvent):[number,number]{const box=pad.getBoundingClientRect();return [e.clientX-box.left,box.bottom-e.clientY]}
pad.onpointerdown=e=>{stroke=[point(e)];pad.setPointerCapture(e.pointerId);ctx.clearRect(0,0,320,140);ctx.beginPath();ctx.moveTo(stroke[0][0],140-stroke[0][1])}
pad.onpointermove=e=>{if(pad.hasPointerCapture(e.pointerId)&&stroke.length<1024){const p=point(e);stroke.push(p);ctx.lineTo(p[0],140-p[1]);ctx.stroke()}}
pad.onpointerup=e=>attempt(()=>{stroke.push(point(e));stage({...recipe.settings,outline:stroke.slice(0,1024)})})
el('save').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(accepted,null,2)]));const a=document.createElement('a');a.href=url;a.download='作品.brush.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
el<HTMLInputElement>('open').onchange=async e=>{const f=(e.target as HTMLInputElement).files?.[0];if(f){const data=await f.text();attempt(()=>stage(JSON.parse(data)))}}
stage(accepted);requestAnimationFrame(tick)

el('actors').onclick=async()=>{const button=el<HTMLButtonElement>('actors');button.disabled=true
 try{stageActors=await createStage(scene);stageActors.accept(accepted);draw()}catch(e){button.disabled=false;el('status').textContent=String(e)}}
el('effects').onclick=()=>{showEffect=!showEffect;draw()}
el('project').onclick=()=>{if(!stageActors){el('status').textContent='请先载入双人试演';return}
 const data=structuredClone(stageActors.project());if(moved)data.actors[0].pos.z+=.5
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)]))
 const a=document.createElement('a');a.href=url;a.download='作品.skillproject';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
