import {modify, pt, isLocalPattern, type Project} from '../../sdk/document'
import type {Point} from '../../sdk/model'
export {mountInk,type InkHost,type InkInput,type InkContext} from './ink'

type Pixel = {x:number,y:number}
export type Hit = {label:string, point:Point, actorId?:number, kind:'actor'|'shot'|'ground'}
export type Mode = 'pick'|'aim'|'area'|'bend'
export interface GestureHost {
  project:Project // accepted document, stable reference until changed
  activeId:string
  frame?:number
  projectPoint(point:Point):Pixel|null
  unprojectGround(pixel:Pixel):Point|null
  geometry?():{origin:Point,goal:Point,center:Point}
  hits?():Hit[]
  onSelect?(hit:Hit):void
  requestPreview(candidate:Project, original:Project, frame:number):void
  cancel():void
  onCommit():void
}
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v))
export function edit(base:Project,id:string,mode:Exclude<Mode,'pick'>,point:Point,origin:Point,goal:Point,center:Point){
  if (![point.x,point.z,origin.x,origin.z,goal.x,goal.z,center.x,center.z].every(Number.isFinite)) throw Error('坐标无效')
  const skill=base.skills.find(s=>s.id===id)
  if(!skill)throw Error('请先选择一招')
  if(mode==='area')return modify(base,id,{area:clamp(Math.hypot(point.x-center.x,point.z-center.z),0,8)})
  if(isLocalPattern(skill))throw Error('此招在角色身边释放')
  if(mode==='aim')return {...modify(base,id,{target:'ground'}),aim:pt(clamp(point.x,-40,40),clamp(point.z,-40,40))}
  const dx=goal.x-origin.x,dz=goal.z-origin.z,length=Math.hypot(dx,dz)
  if(length<.001)throw Error('起点和终点重合')
  const bend=((point.x-(goal.x+origin.x)/2)*dz-(point.z-(goal.z+origin.z)/2)*dx)/length
  return modify(base,id,{path:'arc',bend:clamp(bend,-4,4)})
}

export function mountGesture(container:HTMLElement,host:GestureHost):()=>void{
  const bar=document.createElement('div')
  bar.style.cssText='position:absolute;z-index:5;bottom:8px;left:8px;max-width:96%;display:flex;flex-wrap:wrap;gap:4px;align-items:center;background:#142b36;color:white;padding:6px;border-radius:8px'
  container.append(bar)
  const abort=new AbortController(),opts={signal:abort.signal}
  let mode:Mode='pick', pending=false
  let drag:{id:number,base:Project,skill:string,frame:number,geometry:ReturnType<NonNullable<GestureHost['geometry']>>}|undefined
  const oldTouch=container.style.touchAction
  const note=document.createElement('output'), choices=document.createElement('span')
  const button=(label:string,fn:()=>void,parent:HTMLElement=bar)=>{
    const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;parent.append(b);return b
  }
  function clear(){
    if(pending)host.cancel()
    pending=false;commit.hidden=cancel.hidden=true;note.textContent=''
  }
  const modes:Mode[]=['pick','aim','area','bend']
  const buttons=modes.map((m,i)=>button(['点选','落点','范围','弯轨迹'][i],()=>{
    clear();drag=undefined;mode=m;choices.replaceChildren()
    buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)))
    container.style.touchAction=m==='pick'?oldTouch:'none'
    note.textContent=m==='pick'?'':'点击或拖到新位置'
  }))
  const commit=button('采用',()=>{if(pending){host.onCommit();pending=false;clear()}})
  const cancel=button('放弃',clear)
  bar.append(choices,note);buttons[0].click()
  const pixel=(e:PointerEvent)=>{const r=container.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
  container.addEventListener('pointerdown',e=>{
    if(bar.contains(e.target as Node)||drag||!e.isPrimary||e.button!==0)return
    const base=host.project,origin=base.actors[0].pos,goal=base.aim
    const skill=base.skills.find(s=>s.id===host.activeId)
    const geometry=host.geometry?.()??{origin,goal,center:skill&&isLocalPattern(skill)?origin:goal}
    drag={id:e.pointerId,base,skill:host.activeId,frame:host.frame??0,geometry}
    if(mode!=='pick')container.setPointerCapture(e.pointerId)
  },opts)
  function update(e:PointerEvent){
    if(!drag||drag.id!==e.pointerId||mode==='pick')return
    if(host.project!==drag.base||host.activeId!==drag.skill){drag=undefined;clear();return}
    const p=host.unprojectGround(pixel(e))
    if(!p){clear();note.textContent='请指向可见地面';return}
    try{
      const {origin,goal,center}=drag.geometry
      const next=edit(drag.base,drag.skill,mode,p,origin,goal,center)
      host.requestPreview(next,drag.base,drag.frame)
      pending=true;commit.hidden=cancel.hidden=false;note.textContent='同帧对比 · '+drag.frame
    }catch(err){clear();note.textContent=String(err)}
  }
  container.addEventListener('pointermove',update,opts)
  container.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId)return
    if(mode!=='pick')update(e)
    else{
      const p=pixel(e),ground=host.unprojectGround(p)
      const list=host.hits?.()??host.project.actors.map(a=>({kind:'actor' as const,actorId:a.id,label:'角色 '+a.id,point:a.pos}))
      const hits=list.filter(h=>{const q=host.projectPoint(h.point);return q&&Math.hypot(p.x-q.x,p.y-q.y)<=22})
      if(!hits.length&&ground)hits.push({kind:'ground',label:'地面',point:ground})
      choices.replaceChildren()
      const select=(h:Hit)=>{host.onSelect?.(h);note.textContent=h.label;choices.replaceChildren()}
      if(hits.length===1)select(hits[0])
      else for(const h of hits)button(h.label,()=>select(h),choices)
    }
    drag=undefined
  },opts)
  const interrupted=(e:PointerEvent)=>{if(drag?.id===e.pointerId){drag=undefined;clear()}}
  container.addEventListener('pointercancel',interrupted,opts)
  container.addEventListener('lostpointercapture',interrupted,opts)
  container.addEventListener('pointerleave',e=>{if(mode==='pick')interrupted(e)},opts)
  return ()=>{abort.abort();clear();container.style.touchAction=oldTouch;bar.remove()}
}
