import {useRef,useState,type PointerEvent} from 'react'
import {Modal,Btn} from './ui.js'
import type {ImageBox} from '../sdk/index.js'

type Point=[number,number]
function coords(e:PointerEvent<HTMLDivElement>):Point{
  const r=e.currentTarget.getBoundingClientRect()
  const unit=(v:number)=>Math.round(Math.max(0,Math.min(1,v))*999)
  return [unit((e.clientX-r.left)/r.width),unit((e.clientY-r.top)/r.height)]
}
/** A normalized image rectangle is a retrieval query only. It does not
 * introduce a camera, a ground plane or a stroke in the project. */
export function ImageRegion({image,box,close,choose}:{
  image:string,box?:ImageBox,close:()=>void,choose:(box?:ImageBox)=>void,
}){
  const drag=useRef<{id:number,start:Point}>(undefined)
  const [region,draw]=useState<ImageBox|undefined>(box)
  function move(e:PointerEvent<HTMLDivElement>){
    const active=drag.current
    if(e.pointerId!==active?.id)return
    const [x,y]=active.start,[u,v]=coords(e)
    draw([Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v)])
  }
  const [x,y,u,v]=region??[0,0,999,999]
  const pc=(n:number)=>100*n/999+'%'
  return <Modal title="拖框选出想找的物件" wide close={close}>
    <section className="cropBox">
      <div aria-label="图片查找范围" className="cropFrame" onPointerDown={e=>{
        if(!e.isPrimary||e.button!==0)return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current={id:e.pointerId,start:coords(e)};move(e)
      }} onPointerMove={move} onPointerUp={e=>{
        move(e)
        if(e.pointerId===drag.current?.id)drag.current=undefined
      }} onPointerCancel={()=>{drag.current=undefined;draw(box)}}>
        <img src={image} alt="待查找的图片" draggable={false}/>
        {region&&<span style={{left:pc(x),top:pc(y),width:pc(u-x),height:pc(v-y)}}/>}
      </div>
    </section>
    <footer><Btn label="用整张图" onClick={()=>choose()}>用整张图</Btn>
      <Btn label="只找框里的物件" className="primary" disabled={!region||x>=u||y>=v}
        onClick={()=>choose(region)}>只找框里的物件</Btn></footer>
  </Modal>
}
