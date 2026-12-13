import {View} from '../../app/view'
import {createRuntime} from '../../sdk/runtime'
import {projectSchema} from '../../sdk/document'
const canvas=document.querySelector('canvas')
const noop=()=>{}
let p,error
const view=new View(canvas,await createRuntime(),{loaded:noop,linked:noop,pick:noop,measured:noop,curve:noop,move:noop,error:msg=>{error=msg}})
const frame=(skill,time,showFx)=>view.draw({project:p,skill,time,showFx,camera:'film',drawPath:false,high:false,offset:0},true)
window.start=async data=>{
  p=projectSchema.parse(data)
  frame(undefined,0,false)
  while(view.actors.size<p.actors.length){
    if(error)throw Error(error)
    await new Promise(resolve=>setTimeout(resolve,25))
  }
}
window.take=(i,f,mode,n)=>{
  const skill=p.skills[i],film=mode==='film'||mode==='swap',d=mode==='reverse'?-1:1
  const at=f/p.fps
  const q=film?skill:{...skill,cameraKeys:[{at:0,eye:{x:1.22*d,y:1.78,z:(i===3?6:4.9)*d},focus:{x:0,y:i===3?1.34:.99,z:0}}]}
  const timing=mode.startsWith('timing')
  const result=frame(timing?skill:q,at,timing?n>=2:film)
  const actor=view.actors.get(p.actors[0].id).actor
  return {jpg:canvas.toDataURL('image/jpeg',.96),hand:actor.point(skill.hand),contacts:result.contacts,layers:view.layers.length,shots:result.shots.map(x=>x.pos)}
}
