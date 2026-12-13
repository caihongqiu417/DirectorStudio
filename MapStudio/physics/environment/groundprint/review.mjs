// Browser fixture: rendered with the actual MapStudio land mesh and shader.
// The scene is an isolated SDK proposal. Nothing is approved in the editor.
import * as T from 'three'
import {Session,blank,compile} from '../../../sdk/index.ts'
import {Palette,TextureBank} from '../../../renderer/kit.ts'
import {terrain} from '../../../renderer/landscape.ts'
import {playerGround} from '../../../renderer/player-ground.ts'
import {createGroundprint} from './index.mjs'
import {createGroundprintView} from '../../../../StudioKit/groundprint-view.js'

const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.setSize(896,504)
document.body.appendChild(renderer.domElement)
const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
window.device=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)
const bank=new TextureBank()
window.prepare=async(material,reverse=false)=>{
  const edit=new Session(blank())
  // The map palette has no snow texture. Use a neutral white test material
  // only for this shot, on the same indexed terrain surface as the other takes.
  const ground=material==='snow'?'sand':material
  const proposal=edit.propose([{op:'terrain',values:{span:60,ground,high:ground,steep:ground}},
    {op:'sky',values:{wet:material==='soil'?.8:0}}],'Footprint review')
  const site=compile(proposal.world),pal=new Palette(site.world,bank)
  await pal.prepare()
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(41,16/9,.03,80)
  const land=terrain(site,pal,false).mesh,original=land.geometry
  if(material==='snow')land.material=new T.MeshStandardMaterial({color:0xd7e2ee,roughness:.95,vertexColors:true})
  scene.add(land,new T.HemisphereLight(0xb8d9ff,0x6f653d,1.22))
  const sun=new T.DirectionalLight(0xffecd2,3.4)
  sun.position.set(-2,1,-.9);scene.add(sun)
  camera.position.set(reverse?-.44:.44,1.52,reverse?-2.04:2.04)
  camera.lookAt(0,0,.12)
  const stage={THREE:T,scene,camera,canvas:renderer.domElement,...playerGround(site)}
  const surface=(x,z)=>({height:stage.ground(x,z),material,water:null})
  const view=createGroundprintView(stage,{createGroundprint,surface})
  const times=[]
  const mirror=reverse?-1:1
  window.frame=f=>{
    const x=-1.8+f*.065
    const actors=f<55?[{id:0,x,y:0,z:-.22*mirror,yaw:Math.PI/2,vx:1.56,grounded:true}]:[]
    if(f>=17&&f<=32){
      const point={x:-1.1+(f-17)*.044,y:0,z:.33*mirror}
      actors.push({id:1,...point,feet:[point],yaw:Math.PI/2,vx:1.056})
    }
    const hits=f===40?[{id:2,x:.71,y:.03,z:.42*mirror,radius:.45,strength:.83}]:[]
    const start=performance.now()
    view.step(1/24,{actors,hits,weather:{rain:material==='soil'?1:0}})
    view.draw()
    times.push(performance.now()-start)
    renderer.render(scene,camera)
    return renderer.domElement.toDataURL('image/jpeg',.94).split(',')[1]
  }
  window.report=()=>{
    const pos=scene.getObjectByName('Groundprint').geometry.attributes.position
    const mark=view.simulation.marks.find(m=>m.kind==='hit')
    const ray=new T.Raycaster(new T.Vector3(mark.x,2,mark.z),new T.Vector3(0,-1,0))
    const observed=ray.intersectObjects(scene.children)[0].point.y
    const expected=view.simulation.sample(mark.x,mark.z).height
    let min=0,max=0
    for(let k=0;k<pos.count;k++){min=Math.min(min,pos.getY(k));max=Math.max(max,pos.getY(k))}
    const marks=view.simulation.marks.length,calls=renderer.info.render.calls
    view.dispose()
    const restored=land.geometry===original&&!scene.getObjectByName('Groundprint')
    times.sort((a,b)=>a-b)
    original.dispose();pal.dispose()
    if(material==='snow')land.material.dispose()
    return {material,marks,calls,observed,expected,min,max,restored,p50:times[32],p95:times[60],peak:times.at(-1)}
  }
  return proposal.world
}
