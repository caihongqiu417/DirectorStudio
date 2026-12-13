import * as T from 'three'
import {loadPerformer} from './index'
import {Session,emptyProject,createSkill} from '../../sdk/document'

const session=new Session(emptyProject(['vellum','ochre']))
const acts=['gather','sweep','leap','move'] as const
// Companion blocking sheet for this four-beat study. Project Skill has no move action.
const blocking:Record<string,{distance:number}>={'beat-3':{distance:.38}}
const labels=['聚气','挥出月弧','跃起落地','平移闪身']
const scene=new T.Scene();scene.background=new T.Color(0x333544)
const camera=new T.PerspectiveCamera(29,640/400,.1,40)
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(640,400)
document.body.append(renderer.domElement)
scene.add(new T.HemisphereLight(0xffedcf,0xb5a3bd,2.0))
const light=new T.DirectionalLight(0xfff5e4,2);light.position.set(-2,4,3);scene.add(light)
const grid=new T.GridHelper(12,36,0x81848a,0x595c68);scene.add(grid)
const actors=await Promise.all([loadPerformer('vellum'),loadPerformer('ochre')])
actors.forEach(a=>scene.add(a.root))
const charms=actors.map(a=>{
 const ring=new T.Mesh(new T.TorusGeometry(.049,.006,8,24),new T.MeshStandardMaterial({color:0xffd484}))
 ring.position.y=-.049;a.root.getObjectByName('right')!.add(ring);return ring
})
const fx=actors.map(()=>{const arc=new T.Mesh(new T.TorusGeometry(.32,.015,6,40,Math.PI*1.6),new T.MeshBasicMaterial({color:0xb7f6e3}));scene.add(arc);return arc})
let frame=0,view='front',playing=false
function draw(f:number,v=view){
 frame=f;view=v
 const i=Math.min(3,Math.floor(f/49)),local=f%49,s=session.current.skills[i]
 const t=local/30
 const travel=s?blocking[s.id]?.distance??0:0
 camera.position.set(v==='rear'?-1.1:v==='fx'?.7*Math.sin(f/55):.65,1.32,v==='rear'?-4.5:4.5);camera.lookAt(0,1,0)
 actors.forEach((a,k)=>{
 const hand=s?.hand??'right'
 const position=session.current.actors[k]?.pos
 a.root.position.set((position?.x??0)*(v==='swap'?-1:1)+travel*T.MathUtils.smoothstep(local,8,30),position?.y??0,position?.z??0)
 a.sample({action:s?(travel?'move':s.action):'idle',time:t,duration:s?s.release+s.recovery:1.6,release:s?.release??22/30,power:s?.power??1,hand})
 const anchor=a.point(hand)
 charms[k].visible=v==='fx';fx[k].visible=v==='fx'&&local>11&&local<36
 fx[k].position.copy(anchor);fx[k].rotation.set(.32,local*.07,local*.04)
 fx[k].scale.setScalar(i===0?.3+.2*Math.sin(t*4):.7)
 })
 renderer.render(scene,camera)
 document.querySelector('output')!.textContent=(session.current.skills[i]?.name??'空工程')+' · '+local+' / 48'
}
function revisePower(){
 const p=structuredClone(session.current)
 const beat=p.skills[Math.min(3,Math.floor(frame/49))]
 if(!beat)return
 beat.power=beat.power>=1.49?.5:Math.min(1.5,Math.round((beat.power+.1)*10)/10)
 session.propose(p);draw(frame)
}
function edit(){
 const p=structuredClone(session.accepted)
 p.actors=p.actors.slice(0,2)
 p.actors.forEach((actor,i)=>{actor.pos={x:i===0?-.65:.65,y:0,z:0}})
 p.skills=acts.map((action,i)=>({...createSkill(labels[i],'beat-'+i),action:action==='move'?'cast':action,hand:i===0?'center':'right',release:22/30,recovery:26/30,prop:'none',pattern:i===1?'sweep':'flight'}))
 p.graph={edges:p.skills.slice(1).map((s,i)=>({from:p.skills[i].id,to:s.id,when:'finish',wait:0,passive:false})),positions:Object.fromEntries(p.skills.map((s,i)=>[s.id,{x:i*180,y:60}]))}
 session.propose(p);draw(0)
}
function button(label:string,fn:()=>void){const b=document.createElement('button');b.textContent=label;b.onclick=fn;document.body.append(b)}
button('预览四段表演',edit);button('采用',()=>session.accept());button('取消',()=>{session.cancel();draw(0)})
button('调本段发力',revisePower);button('上一帧',()=>draw((frame+195)%196));button('下一帧',()=>draw((frame+1)%196))
button('播放 / 暂停',()=>{playing=!playing;let start=performance.now()-frame*1000/30;function tick(now:number){if(!playing)return;draw(Math.floor((now-start)*.03)%196);requestAnimationFrame(tick)}if(playing)requestAnimationFrame(tick)})
for(const [label,v] of [['全身','front'],['反面','rear'],['效果','fx'],['换位','swap']])button(label,()=>draw(frame,v))
button('保存工程',()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(session.accepted,null,2)]));a.download='motionlab.skillproject';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)})
const input=document.createElement('input');input.type='file';input.accept='.skillproject';input.onchange=async()=>{if(input.files?.[0]){session.propose(JSON.parse(await input.files[0].text()));draw(0)}};document.body.append(input)
Object.assign(window,{review:{draw,save:()=>session.accepted}})
draw(0)
