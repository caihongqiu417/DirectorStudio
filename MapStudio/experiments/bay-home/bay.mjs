import * as T from 'three'
import {compile,Session} from '../../sdk/index.ts'
import {Cache,buildView} from '../../renderer/set.ts'
import {Film} from '../../renderer/light.ts'
import {openProject,saveProject,download} from '../../app/files.ts'
import {cameras} from './village.mjs'
import {controls} from './controls.mjs'
const params=new URLSearchParams(location.search)
const $=s=>document.querySelector(s),screen=$('canvas')
const canvas=params.has('review')?screen:document.createElement('canvas')
const display=screen===canvas?null:screen.getContext('2d',{alpha:false})
// Only cache a stationary, fully drawn camera. A change of pose, project,
// sky or geometry requires a new render. Limit this to the last two frames.
const stills=[]
function present(source){
  display.drawImage(source,0,0,screen.width,screen.height)
}
const gl=new T.WebGLRenderer({canvas,antialias:true,alpha:false,preserveDrawingBuffer:true,powerPreference:'low-power'})
gl.shadowMap.enabled=true
gl.shadowMap.type=T.PCFShadowMap
gl.toneMapping=T.ACESFilmicToneMapping
const cache=new Cache(),film=new Film(),camera=new T.PerspectiveCamera(47,16/9,.07,3000)
let frame,session,media,shot,original=false,opening
const choose=(sel,options)=>{
  const prev=sel.value
  sel.replaceChildren(...options.map(([id,label])=>new Option(label,id)))
  if(options.some(o=>String(o[0])===prev))sel.value=prev
}
const shots=()=>session.world.cameras.length?session.world.cameras:cameras
async function load(file,preview=false){
  const p=await openProject(file)
  if(p.extensions?.size)throw Error('带扩展的工程请在公共工作台打开。')
  if(preview){opening=p;return}
  adopt(p)
}
function adopt(p){
  session=new Session(p.world)
  media=p.media
  choose($('#views'),shots().map(({name},i)=>[i,name]))
  shot=shots()[Number($('#views').value)].view
  original=false
}
async function fetchMap(name){
  const res=await fetch(name+'.zaojing')
  if(!res.ok)throw Error('找不到工程 '+name)
  await load(new File([await res.blob()],name+'.zaojing'))
}
function draw(view=shot,time=0,pass='beauty'){
  camera.position.fromArray(view.eye)
  camera.lookAt(...view.target)
  camera.fov=view.fov
  camera.updateProjectionMatrix()
  cache.clock.value=time
  frame.setPass(pass)
  film.render(gl,frame.scene,camera,frame.lighting,pass==='beauty')
  if(display)present(canvas)
}
async function show(){
  const world=original?session.world:opening?.world??session.preview?.world??session.world
  if(frame?.site.world!==world){
    const next=await buildView(compile(world),cache,world===opening?.world?opening.media:media,!world.nodes.length)
    frame?.dispose()
    frame=next
  }
  const found=stills.find(entry=>entry.world===world&&entry.shot===shot)
  if(display&&found){present(found.bitmap);return}
  draw()
  if(display){
    const bitmap=await createImageBitmap(canvas)
    stills.unshift({world,shot,bitmap})
    if(stills.length>2)stills.pop().bitmap.close()
  }
}
if(params.has('review')){
  window.review=async(name,i,w=1024,view,time=0,pass='beauty')=>{
    if(name)await fetchMap(name)
    if(canvas.width!==w)gl.setSize(w,w*9/16,false)
    shot=view??cameras[i].view
    if(name)await show()
    if(!name||pass!=='beauty')draw(shot,time,pass)
    return canvas.toDataURL('image/jpeg',.957).split(',')[1]
  }
  document.body.dataset.ready='yes'
}else{
  gl.setSize(896,504,false)
  screen.width=canvas.width;screen.height=canvas.height
  await controls({canvas:screen,camera,gl,show,draw,fetchMap,choose,shots,load,
    get opening(){return opening},finish(ok){if(ok)adopt(opening);opening=undefined},
    get frame(){return frame},get session(){return session},get media(){return media},
    get shot(){return shot},set shot(v){shot=v},
    get original(){return original},set original(v){original=v}})
}
