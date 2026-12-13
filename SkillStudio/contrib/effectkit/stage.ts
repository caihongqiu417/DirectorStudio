import * as T from 'three'
import {loadActor} from '../../motion/index.js'
import {createRuntime} from '../../sdk/runtime.js'
import {emptyProject,createSkill,modify,pt,type Project} from '../../sdk/document.js'
import {castAnchors,sampleFx,type CompiledFx,type FxDocument,type FxPoint} from './index.js'
import {Display,floor} from './display.js'

export function blank(){
  const p=emptyProject(['astral','ember'])
  p.actors=p.actors.slice(0,2)
  p.actors[0].pos=pt(-1.85,0);p.actors[1].pos=pt(1.85,0)
  p.aim=pt(1.85,0)
  return p
}
export function projectFor(p:Project,d:FxDocument,heavy:boolean){
  const skill=p.skills[0]??{...createSkill('回旋','turn-01'),count:1,speed:4.6,
    bend:.15,lift:.32,radius:.17,range:3.8,trail:.34,effect:'none' as const,sound:'off' as const,status:false}
  const color=(a:string)=>d.layers.find(l=>l.anchor===a&&l.visible)?.material.color
  return modify({...p,skills:[skill]},skill.id,{
    release:heavy?1:.7,power:heavy?1.35:.85,
    color:color('shot')??d.layers[0]?.material.color??skill.color,
    look:{...skill.look,charge:color('hand'),impact:color('contact'),trail:color('trail')}
  })
}
const point=(v:FxPoint)=>({x:v.x,y:v.y,z:v.z})
export async function makeStage(canvas:HTMLCanvasElement){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,canvas.width/canvas.height,.05,80)
  const renderer=new T.WebGLRenderer({canvas,antialias:!new URLSearchParams(location.search).has('capture'),preserveDrawingBuffer:true})
  renderer.setSize(canvas.width,canvas.height,false)
  const display=new Display()
  scene.add(display.root);floor(scene)
  const [runtime,caster,receiver]=await Promise.all([createRuntime(),loadActor('astral'),loadActor('ember')])
  const actors=[caster,receiver]
  const pads=actors.map(a=>{
    const pad=new T.Mesh(new T.CircleGeometry(.47,48),new T.MeshBasicMaterial({color:0x121c2d}))
    pad.rotation.x=-Math.PI/2;pad.scale.y=.72
    scene.add(a.root,pad)
    return pad
  })
  let prev:Project|undefined,origin:FxPoint
  function pose(p:Project,t:number){
    const s=p.skills[0]
    caster.sample(s?{...s,duration:s.release+s.recovery,time:t}:
      {action:'idle',duration:1,release:.5,time:t,hand:'right',power:1})
  }
  function draw(p:Project,program:CompiledFx,n:number,view:string,show:boolean,solo?:string){
    const t=n/p.fps,s=p.skills[0],a=p.actors[0],b=p.actors[1]
    const yaw=Math.atan2(b.pos.x-a.pos.x,b.pos.z-a.pos.z)
    for(const [i,actor] of actors.entries()){
      const {pos}=p.actors[i]
      actor.root.position.set(pos.x,pos.y,pos.z)
      actor.root.rotation.y=yaw+i*Math.PI
    }
    if(p!==prev&&s){
      pose(p,s.release)
      origin=point(caster.point(s.hand))
    }
    prev=p
    pose(p,t)
    const frame=s?runtime.sample(s,p.actors,t,origin,p.aim):{shots:[],contacts:[],statuses:[]}
    const hit=frame.contacts.find(h=>h.target===b.id)
    const reaction=hit?t-hit.time:-1
    receiver.sample({time:reaction>=0?reaction:t,hand:'right',duration:.64,release:.22,
      action:reaction>=0&&reaction<.64?'hit':'idle',power:.72})
    for(const [i,actor] of actors.entries()){
      const pos=frame.motion?.find(m=>m.target===p.actors[i].id)?.pos??p.actors[i].pos
      actor.root.position.set(pos.x,pos.y,pos.z)
      pads[i].position.set(pos.x,.005,pos.z)
    }
    const hand=point(caster.point(s?.hand??'right'))
    const anchors=castAnchors({actors:p.actors,frame,hand,aim:p.aim,yaw,fps:p.fps,
      release:s?.release??0,interval:s?.interval??0,left:point(caster.point('left')),right:point(caster.point('right')),
      at:(name,id,f)=>{
        if(id===a.id&&(name==='hand'||name==='left'||name==='right')){
          pose(p,f/p.fps)
          const pos=point(caster.point(name==='hand'?s.hand:name))
          pose(p,t)
          return {pos,yaw}
        }
        if(name==='shot'){
          const shot=runtime.sample(s,p.actors,f/p.fps,origin,p.aim).shots.find(v=>v.id===id)
          if(shot)return {pos:shot.pos,yaw}
        }
        const pos=p.actors.find(actor=>actor.id===id)?.pos
        return pos?{pos,yaw}:undefined
      }})
    const fx=sampleFx(program,n,anchors)
    camera.position.set(...(view==='back'?[1.8,2.65,-6.25]:view==='high'?[1,6.5,2.5]:[.1,2.1,6.05]) as [number,number,number])
    camera.lookAt(0,.93,0)
    display.draw({...fx,commands:show?fx.commands:[]},camera,solo)
    renderer.render(scene,camera)
    return {commands:display.root.children.length,points:fx.stats.points,dropped:fx.stats.dropped,
      hand,hit:hit?.time??null,contact:hit?.pos??null,shots:frame.shots.length,tail:frame.tails?.length??0,
      layers:[...new Set(display.root.children.map(m=>m.userData.layer as string))]}
  }
  function pick(x:number,y:number){
    const r=new T.Raycaster()
    r.setFromCamera(new T.Vector2(x,y),camera)
    return r.intersectObjects(display.root.children)[0]?.object.userData.layer as string|undefined
  }
  return {draw,pick}
}
