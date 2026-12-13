import { blank, Session, circle, type Op } from '../sdk/index.js'
import { Viewport } from '../renderer/viewport.js'
import './bench.css'
const stage=document.createElement('canvas')
document.body.appendChild(stage)
const v=new Viewport(stage,{hit:console.log,mark:console.log,move:console.log,place:console.log,status:console.log,lens:console.log})
// Capture diagnostic only. The ordinary benchmark keeps 4x MSAA.
if(new URLSearchParams(location.search).get('msaa')==='0')v.film.target.samples=0
const s=new Session(blank('视口测色',357))
const ops:Op[]=[
  {op:'terrain',values:{form:'valley',span:120,relief:31,cover:.32}},
  {op:'sky',values:{hour:17.1,season:'autumn',haze:.38,wet:.45,cloud:.1,azimuth:-47}},
  {op:'insert',node:{id:'street',name:'路',body:{kind:'path',points:[[2,28],[-1,9],[-2,4],[-4,-2],[-2,-14]],surface:'moss'}}},
  {op:'insert',node:{id:'home',name:'屋',position:[2,0,-7],body:{kind:'building',width:8,depth:7,porch:1.1,roof:'swept',detail:.94,floors:2}}},
  {op:'insert',node:{id:'tower',name:'楼',position:[-6,0,-22],body:{kind:'building',width:8,depth:8,wall:'vermillion',stepped:.55,roof:'swept',floors:5}}},
  {op:'insert',node:{id:'grove',name:'树',body:{kind:'scatter',area:circle([0,0],43),assets:['pine','maple','birch'],spacing:3.9,density:3}}},
  {op:'insert',node:{id:'fern',name:'灌木',body:{kind:'scatter',area:circle([0,0],19),assets:['underbrush','fern','rocks'],density:14,spacing:1}}},
  {op:'insert',node:{id:'l',name:'灯',position:[1.8,0,4.6],body:{kind:'prop',asset:'lantern'}}},
  {op:'insert',node:{id:'water',name:'河',body:{kind:'path',use:'river',points:[[-23,3],[-6,2],[4,3],[18,3]],width:3.8}}},
  {op:'insert',node:{id:'bridge',name:'桥',body:{kind:'path',use:'bridge',points:[[-2.8,-1],[-1.9,5]],width:3.7}}},
]
const p=s.propose(ops)
const t=performance.now()
await v.show(p.world,new Map())
v.look({eye:[4,4,15],target:[0,3,-5],aspect:1.6,fov:49})
Object.assign(window,{viewport:v,session:s})
console.log('BENCH_READY',performance.now()-t,v.active?.site.objects.length)
