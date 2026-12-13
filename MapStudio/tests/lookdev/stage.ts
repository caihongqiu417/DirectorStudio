import {blank,Session,type View} from '../../sdk/index.js'
import {Viewport} from '../../renderer/viewport.js'
import {complete,installLook,layers,type Look,filmWithLook} from '../../renderer/lookdev/index.js'
import {measureSky} from '../../renderer/lookdev/sky.js'
import {DataTexture} from 'three'
import {scenes,weather} from './scenes.js'
import {isolate} from './glow.js'
import {meter} from './measure.js'
import {openProject,saveProject} from '../../app/files.js'

document.body.style.margin='0'
const canvas=document.createElement('canvas')
canvas.style.cssText='width:100vw;height:100vh;display:block'
document.body.append(canvas)
const v=new Viewport(canvas,{lens(){},hit(){},move(){},place(){},mark(){},status(){}})
v.paused=true
const look=installLook(v)
let session=new Session(blank()),media=new Map<string,Blob>()
const gl=v.gl.getContext()
function pose(view:View,seconds:number,preset:string){
  const settings:Look=preset==='all'?complete:preset==='old'?{}:{[preset]:true}
  look.set(settings)
  const begin=performance.now()
  v.renderAt(view,seconds,'beauty')
  // One blocking pixel includes actual WebGL execution in the latency.
  gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
  return performance.now()-begin
}
const png=()=>canvas.toDataURL().split(',')[1]
async function preview(id:string,sky:string){
  const study=scenes.find(s=>s.id===id)!
  session=new Session(blank())
  media=new Map()
  const p=session.propose([...study.ops,{op:'sky',values:weather[sky]}],study.title)
  await v.show(p.world,media)
  const skyMap=v.active!.scene.background
  return {id:p.id,diff:p.diff,sky:skyMap instanceof DataTexture?measureSky(skyMap):null}
}
async function load(bytes:string){
  const project=await openProject(new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],'input.zaojing'))
  session=new Session(project.world)
  media=project.media
  await v.show(session.world,media)
  return session.world
}
async function save(){
  if(session.preview)throw Error('需要先确认')
  const bytes=await (await saveProject(session.world,media)).arrayBuffer()
  let raw=''
  for(const byte of new Uint8Array(bytes))raw+=String.fromCharCode(byte)
  return btoa(raw)
}
Object.assign(window,{lab:{v,look,pose,png,scenes,weather,layers,preview,load,save,isolate,meter:meter(v),
  confirm:(token:string)=>session.approve(token),
  discard:(token:string)=>session.discard(token)}})

// Dedicated software capture. Present a single held frame over and over,
// only when launched with this explicit test parameter.
if(location.search==='?rdc'||location.search==='?one'){
  canvas.style.cssText='width:960px;height:540px;display:block'
  // A single-sample diagnostic uses the same scene and shaders, isolated
  // from the production MSAA measurements and exclusively for pixel history.
  if(location.search==='?one'){
    const diagnostic=filmWithLook()
    diagnostic.target.samples=0
    const mat=diagnostic.material
    mat.uniforms.depthAir.value=mat.uniforms.softPeak.value=true
    mat.uniforms.cloudCover.value=weather.sunset.cloud
    mat.uniforms.keyPower.value=1
    look.dispose()
    v.film.render=diagnostic.render.bind(diagnostic)
  }
  void preview('yard','sunset').then(p=>{
    session.approve(p.id)
    if(location.search==='?one'){
      const scene=v.active!.scene
      const a=measureSky(scene.background as DataTexture).azimuth
      if(a!==null)scene.backgroundRotation.y=session.world.sky.azimuth*Math.PI/180-a
    }
    const view=scenes.find(s=>s.id==='yard')!.extra.backlit
    let remaining=70
    function replay(){
      pose(view,1.25,'all')
      if(--remaining)requestAnimationFrame(replay)
    }
    replay()
  })
}
