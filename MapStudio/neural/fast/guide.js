import {makeCamera} from '../../renderer/viewport.ts'

/** Dedicated paused preview viewport only. Draw the authored environment
 * upstream of any colour prediction. No scene snapshot is committed.
 * 'sky' changes just the backdrop. 'lit' renders the scene's light rig
 * directly, without detail instances, fog or the Film screen-space pass.
 */
export function drawGuide(v,view,seconds,source='lit'){
  if(!v.paused||!v.active||!v.isReady)throw Error('需要已就绪的独立暂停视口')
  if(source==='surface'||source==='beauty'){
    v.renderAt(view,seconds,source)
    return v.canvas
  }
  if(!['lit','sky'].includes(source))throw Error('未知预览输入')
  const {active:s,gl}=v
  const {scene,lighting}=s
  const cam=makeCamera(view,v.canvas.width/v.canvas.height)
  const old={clock:v.cache.clock.value,pass:v.pass,exposure:gl.toneMappingExposure,
    target:gl.getRenderTarget(),fog:scene.fog,background:scene.background}
  const details=[]
  try{
    v.cache.clock.value=seconds
    s.setPass('beauty') // select authored parameters only, no draw
    const background=scene.background
    scene.fog=null
    gl.setRenderTarget(null)
    if(source==='sky'){
      s.setPass('surface')
      scene.background=background
      v.film.render(gl,scene,cam,lighting,false)
    }else{
      scene.traverse(obj=>{
        if(obj.userData.detail&&obj.visible){
          details.push(obj)
          obj.visible=false
        }
      })
      gl.toneMappingExposure=lighting.exposure
      gl.render(scene,cam)
    }
    return v.canvas
  }finally{
    for(const obj of details)obj.visible=true
    s.setPass(old.pass)
    scene.fog=old.fog
    scene.background=old.background
    gl.toneMappingExposure=old.exposure
    gl.setRenderTarget(old.target)
    v.cache.clock.value=old.clock
  }
}

/** Call on a shot boundary (also after proposing or discarding an edit).
 * Fit from one aligned pair. Further frames never read the beauty pass. */
export function shotCamera(v,preview){
  const key=document.createElement('canvas')
  const ctx=key.getContext('2d',{alpha:false})
  let generation=0,ready=false,source
  function reset(){
    ++generation
    ready=false
    preview.reset()
  }
  async function begin(view,time,layer='lit'){
    reset()
    const id=generation
    source=layer
    const anchor=drawGuide(v,view,time,'beauty')
    key.width=anchor.width
    key.height=anchor.height
    ctx.drawImage(anchor,0,0)
    const material=drawGuide(v,view,time,source)
    const reply=await preview.request(material,'surface',id,key,true)
    if(id!==generation)return
    if(!reply?.shot||!reply.reset)throw Error('首帧校色未就绪')
    ready=true
    return reply
  }
  async function picture(view,time){
    if(!ready)return
    const id=generation
    const frame=await preview.request(drawGuide(v,view,time,source),'surface',id)
    if(id!==generation)return
    if(frame&&!frame.shot){
      reset()
      throw Error('预览流已更换，请重新给出首帧')
    }
    return frame
  }
  return {begin,picture,reset}
}
