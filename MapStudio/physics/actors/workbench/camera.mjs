import {raster} from '../../core/screen/raster.mjs'
import {add,sub,rotate,compose,axisAngle,mul} from '../math.mjs'

export function camera(canvas){
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
  let key,draw,picture
  return (joints,bodies,fit,view,yaw,zoom)=>{
    const rect=canvas.getBoundingClientRect()
    if(!rect.width||!rect.height)return
    const resolution=Math.min(devicePixelRatio,1.5,Math.sqrt(610000/(rect.width*rect.height)))
    const w=Math.round(rect.width*resolution),h=Math.round(rect.height*resolution)
    const q=axisAngle([0,1,0],yaw)
    const place=p=>add(fit.center,rotate(q,sub(p,fit.center)))
    const current=[...fit.center,...fit.span,w,h,view,zoom].join(',')
    if(current!==key){
      canvas.width=w
      canvas.height=h
      draw=raster({...fit,span:mul(fit.span,1/zoom)},w,h,view)
      picture=ctx.createImageData(w,h)
      key=current
    }
    const props=[]
    for(const b of bodies){
      const rotation=compose(q,b.rotation)
      const position=place(b.position)
      props.push({position,rotation,shape:{type:'box',size:mul(b.halfExtents,2)}})
      if(b.supports.includes('seat')){
        const [x,y,z]=b.halfExtents,leg=position[1]-y
        if(leg<=0)continue
        for(const a of [-1,1])for(const c of [-1,1]){
          const p=add(position,rotate(rotation,[a*.83*x,-leg/2-y,c*.78*z]))
          props.push({position:p,rotation,shape:{type:'box',size:[.033,leg,.033]}})
        }
      }
    }
    const actor={joints:Object.fromEntries(Object.entries(joints).map(([k,p])=>[k,place(p)]))}
    picture.data.set(draw({actors:[actor],bodies:props},false,false))
    ctx.putImageData(picture,0,0)
  }
}
