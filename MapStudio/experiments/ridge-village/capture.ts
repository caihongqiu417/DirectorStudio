import {Viewport} from '../../renderer/viewport.js'
import {openProject,saveProject} from '../../app/files.js'
import {assets} from './assets.js'
import {village,seed,cameras} from './content.js'
import {fixture,follow,pathOf} from './recipe.js'
import type {View} from '../../sdk/model.js'

const canvas=document.createElement('canvas')
canvas.style.cssText='width:100vw;height:100vh;display:block'
document.body.replaceChildren(canvas)
const v=new Viewport(canvas,{lens(){},hit(){},move(){},place(){},mark(){},status(){}})
v.paused=true
const gl=v.gl.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
const software=gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)
if(!String(software).includes('SwiftShader')) throw Error('仅允许软件渲染')
const kit=await assets()
const {session,steps}=fixture(village(kit.items),seed,'ridge_autumn')
const jpeg=()=>canvas.toDataURL('image/jpeg',.96).split(',')[1]
const frame=(view:View,time=1,pass:'beauty'|'surface'|'block'='beauty')=>{
  v.renderAt(view,time,pass)
  return jpeg()
}
const load=async(stage=steps.length-1)=>{
  const doc=steps[stage]
  const file=new File([await saveProject(doc,kit.media)],'scene.zaojing')
  const {world,media}=await openProject(file)
  if(JSON.stringify(world)!==JSON.stringify(doc))throw Error('工程往返失败')
  v.look(cameras.at(-1)!.view)
  await v.show(world,media,!stage)
  const bytes=new Uint8Array(await file.arrayBuffer())
  let raw=''
  for(const byte of bytes)raw+=String.fromCharCode(byte)
  return {bytes:btoa(raw),objects:v.active!.site.objects.length,notes:v.active!.site.notes}
}
function profile(){
  const scene=v.active!.scene
  const counts:any[]=[]
  scene.traverse((o:any)=>{
    if(!o.isMesh)return
    const geo=o.geometry
    const triangles=(geo.index?.count??geo.attributes.position.count)/3*(o.count??1)
    counts.push({name:o.name||o.material.name,triangles,instances:o.count})
  })
  v.gl.shadowMap.autoUpdate=false
  v.film.target.samples=0
  v.film.target.dispose()
  return counts.sort((a,b)=>b.triangles-a.triangles).slice(0,20)
}
function track(shot:{road:string,near:[number,number],speed:number,fps:number,count:number}){
  const {road,near,speed,fps,count}=shot,site=v.active!.site,curve=pathOf(site,road)
  const start=curve.nearest(near).t*curve.length
  const end=start+speed*(count-1)/fps
  if(end>curve.length)throw Error('路线长度不足')
  const route=follow(site,curve,start,end,count-1)
  return route.map(([x,y,z],i)=>{
    const seconds=i/fps
    const [a,b]=curve.at((start+speed*seconds+11)/curve.length).point
    const glance=1.7*Math.sin(Math.PI*seconds/4)*Math.exp(-((seconds-6)**2)/6)
    const view:View={eye:[x,y+1.67,z],target:[a+glance,y+2.32+.28*Math.cos(.6*seconds),b],fov:60,aspect:16/9}
    return {view,seconds,feet:[x,y,z]}
  })
}
const state={software,cameras,stages:session.history,frame,load,profile,track}
Object.assign(window,{capture:state})
