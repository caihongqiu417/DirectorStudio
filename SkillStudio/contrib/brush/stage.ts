import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Session,emptyProject,createSkill,modify} from '../../sdk/document'
import type {BrushInput} from './index'
export async function createStage(scene:T.Scene,positions?:readonly (readonly [number,number])[]){
 const project=emptyProject(['astral','ember'])
 project.actors=project.actors.slice(0,positions?.length??2)
 project.actors[0].pos.x=-1.45;project.actors[1].pos.x=1.45;project.actors[1].pos.z=-.15
 positions?.forEach(([x,z],i)=>{project.actors[i].pos.x=x;project.actors[i].pos.z=z})
 project.skills=[{...createSkill('笔迹','brush-stroke'),effect:'none',status:false}]
 project.graph={edges:[],positions:{'brush-stroke':{x:80,y:80}}}
 const session=new Session(project)
 const light=new T.HemisphereLight(0xfff3de,0x8098ab,2)
 scene.add(light)
 const actors=await Promise.all(project.actors.map(async(a,i)=>{
  const gltf=await new GLTFLoader().loadAsync('/'+a.rig+'.glb')
  const model=gltf.scene,box=new T.Box3().setFromObject(model)
  model.scale.multiplyScalar(a.height/(box.max.y-box.min.y))
  const floor=new T.Box3().setFromObject(model).min.y
  model.position.set(a.pos.x,-floor,a.pos.z)
  model.rotation.y=i?-1.1:1.1
  scene.add(model)
  const mixer=new T.AnimationMixer(model)
  const clip=gltf.animations.find(c=>c.name===(i?'Idle_Loop':'Spell_Simple_Shoot'))!
  const action=mixer.clipAction(clip)
  if(!i){action.setLoop(T.LoopOnce,1);action.clampWhenFinished=true}
  return {model,mixer,action,floor}
 }))
 return {
  sample(t:number,moved:boolean,heights:readonly number[]=[]){actors.forEach(({model,mixer,action,floor},i)=>{
   action.reset().play();mixer.setTime(t)
   model.position.z=project.actors[i].pos.z+(moved&&i===0?.5:0)
   model.position.y=-floor+(heights[i]??0)
  })},
  rootHeights(){return actors.map(a=>a.model.position.y+a.floor)},
  accept(input:BrushInput){session.propose(modify(session.accepted,'brush-stroke',{color:input.color}));session.accept()},
  project(){return session.accepted}
 }
}
