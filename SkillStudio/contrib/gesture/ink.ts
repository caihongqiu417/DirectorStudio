import type {Project} from '../../sdk/document'
import {readSketch} from '../brush/sketch'
import type {PlanePoint} from '../brush/contours'

export type InkTool='select'|'field'|'stroke'|'prop'|'reshape'|'edge'
export type InkContext={project:Project,nodeId:string,frame:number,text:string,tool:InkTool,revision:number}
export type InkInput={context:InkContext,points:PlanePoint[],source:'stroke'|'sketch'|'text'}
export interface InkHost {
  context():InkContext
  /** 在落笔时冻结相机、对象姿态和绘制平面。返回世界 XZ 或道具局部 XZ（米）。 */
  projection(context:InkContext):(cssPixel:PlanePoint)=>PlanePoint|null
  select(cssLoop:PlanePoint[],context:InkContext):void
  preview(input:InkInput):void
  error(message:string):void
}
export function mountInk(canvas:HTMLCanvasElement,file:HTMLInputElement,wordsButton:HTMLButtonElement,host:InkHost,
  clicks?:{enabled:HTMLInputElement,finish:HTMLButtonElement}){
  const abort=new AbortController(),opts={signal:abort.signal}
  const style=canvas.style.touchAction;canvas.style.touchAction='none'
  const c=canvas.getContext('2d')!
  let serial=0
  let pen:{id:number,points:PlanePoint[],context:InkContext,map:ReturnType<InkHost['projection']>}|undefined
  function checked(ctx:InkContext){
    const now=host.context()
    if(abort.signal.aborted||now.revision!==ctx.revision||now.project!==ctx.project||now.frame!==ctx.frame||now.nodeId!==ctx.nodeId||now.tool!==ctx.tool||ctx.text!==now.text)
      throw Error('作品、文字或画面已改变，请重新落笔')
  }
  function attempt(fn:()=>void){try{fn()}catch(e){host.error(e instanceof Error?e.message:String(e))}}
  function clear(){pen=undefined;c.clearRect(0,0,canvas.width,canvas.height)}
  function relative(e:PointerEvent):PlanePoint{
    const box=canvas.getBoundingClientRect()
    return [e.clientX-box.left,e.clientY-box.top]
  }
  function add(p:PlanePoint){
    if(!pen)return
    const prev=pen.points.at(-1)!
    if(Math.hypot(p[0]-prev[0],p[1]-prev[1])<2)return
    if(pen.points.length>=370){clear();host.error('这一笔太长，请分段修改');return}
    pen.points.push(p)
    c.beginPath();c.moveTo(...prev);c.lineTo(...p);c.stroke()
  }
  function submit(){
    const g=pen;clear();if(!g)return
    checked(g.context)
    if(g.context.tool==='select'){host.select(g.points,g.context);return}
    const points=g.points.map(q=>{const p=g.map(q);if(!p)throw Error('笔迹越过绘制平面');return p})
    host.preview({context:g.context,source:'stroke',points})
  }
  clicks?.enabled.addEventListener('change',clear,opts)
  clicks?.finish.addEventListener('click',()=>attempt(submit),opts)
  canvas.addEventListener('pointerdown',e=>attempt(()=>{
    if(!e.isPrimary||e.button!==0)return
    if(pen){
      if(pen.id===-1&&clicks?.enabled.checked){
        try{checked(pen.context);add(relative(e))}catch(err){clear();throw err}
      }
      return
    }
    serial++
    const context=host.context(),map=host.projection(context),box=canvas.getBoundingClientRect()
    canvas.width=Math.round(box.width);canvas.height=Math.round(box.height);c.strokeStyle='#ffd385';c.lineWidth=3
    pen={id:clicks?.enabled.checked?-1:e.pointerId,context,map,points:[relative(e)]}
    if(pen.id!==-1)canvas.setPointerCapture(e.pointerId)
  }),opts)
  canvas.addEventListener('pointermove',e=>{if(pen?.id===e.pointerId)add(relative(e))},opts)
  canvas.addEventListener('pointerup',e=>attempt(()=>{
    if(pen?.id!==e.pointerId)return
    add(relative(e));submit()
  }),opts)
  for(const type of ['pointercancel','lostpointercapture'] as const)
    canvas.addEventListener(type,e=>{if(pen?.id===e.pointerId)clear()},opts)
  wordsButton.addEventListener('click',()=>attempt(()=>{serial++;host.preview({context:host.context(),points:[],source:'text'})}),opts)
  file.addEventListener('change',async()=>{
    const image=file.files?.[0];if(!image)return
    file.value='';const ticket=++serial,context=host.context()
    try{const points=await readSketch(image)
      if(ticket!==serial||abort.signal.aborted)return
      checked(context);host.preview({context,points,source:'sketch'})
    }catch(e){if(ticket===serial&&!abort.signal.aborted)host.error(String(e))}
  },opts)
  return ()=>{serial++;clear();abort.abort();canvas.style.touchAction=style}
}
