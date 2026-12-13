import * as T from 'three'
import {Models,instanceGroups,type Media} from '../../renderer/library.js'
import {compile} from '../../sdk/compiler.js'
import type {World,View} from '../../sdk/model.js'
import {corners,point,gridSize,tile,type Board} from './grid.js'
import {recipes} from './recipe.js'
import {landLevel,seaLevel} from './models.js'

// 专项编辑器只展示独立静态实例。沿用工作台的 GLB 解码、实际包围盒归一化和实例矩阵。
export class Stage{
 readonly scene=new T.Scene()
 readonly camera=new T.PerspectiveCamera(35,1,.2,2800)
 private renderer:T.WebGLRenderer
 private models=new Models({value:0})
 private root?:T.Group
 private key=new T.DirectionalLight(0xffeed1,2.4)
 private aim=new T.Vector3()
 private focus=new T.Spherical()
 constructor(readonly canvas:HTMLCanvasElement,readonly svg:SVGSVGElement){
  this.renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true,powerPreference:'low-power'})
  this.renderer.shadowMap.enabled=true
  this.renderer.shadowMap.type=T.PCFShadowMap
  this.renderer.shadowMap.autoUpdate=false
  this.key.castShadow=true
  this.key.shadow.mapSize.set(2048,2048)
  this.key.shadow.normalBias=.036;this.key.shadow.bias=-.00017
  this.scene.background=new T.Color(0x1a435d)
  this.scene.add(new T.HemisphereLight(0xfff9ec,0xa6c9e2,1.69),this.key,this.key.target)
 }
 resize(){
  const w=this.canvas.clientWidth,h=this.canvas.clientHeight
  this.renderer.setSize(w,h,false)
  this.camera.aspect=w/h;this.camera.updateProjectionMatrix()
 }
 async load(doc:World,media:Media,b:Board){
  const models=await this.models.instances(compile(doc),media)
  if(this.root){
   this.root.removeFromParent()
   this.root.traverse(o=>{if(o instanceof T.InstancedMesh)o.dispose()})
  }
  this.root=instanceGroups(models);this.scene.add(this.root)
  const d=Math.max(b.rows.length,b.rows[0].length)*b.metres*.65
  this.key.position.set(-1.4*d,1.7*d,.93*d)
  Object.assign(this.key.shadow.camera,{left:-d,right:d,top:d,bottom:-d,near:.05,far:d*6})
  this.key.shadow.camera.updateProjectionMatrix()
  this.renderer.shadowMap.needsUpdate=true
 }
 look(view:View){
  this.aim.fromArray(view.target)
  this.focus.setFromVector3(new T.Vector3(...view.eye).sub(this.aim))
  this.camera.fov=view.fov
  this.camera.updateProjectionMatrix()
 }
 rotate(dx:number,dz:number,mode:number){
  const f=this.focus
  if(mode===2){
   f.theta-=dx*.007
   f.phi=T.MathUtils.clamp(f.phi-dz*.006,.001,1.435)
  }else{
   const k=f.radius/this.canvas.clientHeight*.64,a=f.theta
   this.aim.x-=k*(dx*Math.cos(a)+dz*Math.sin(a))
   this.aim.z-=k*(-dx*Math.sin(a)+dz*Math.cos(a))
  }
 }
 zoom(delta:number){
  this.focus.radius=T.MathUtils.clamp(this.focus.radius*Math.exp(delta*.001),3,800)
 }
 draw(){
  this.camera.position.setFromSpherical(this.focus).add(this.aim)
  this.camera.lookAt(this.aim)
  this.renderer.render(this.scene,this.camera)
 }
 overlay(b:Board,visible:boolean,guide:boolean,reach:number[],path:number[],marks:Set<number>){
  const screen=(x:number,y:number,z:number)=>{
   const v=new T.Vector3(x,y,z).multiplyScalar(b.metres).project(this.camera)
   return [((v.x+1)*this.canvas.clientWidth/2).toFixed(1),((1-v.y)*this.canvas.clientHeight/2).toFixed(1)]
  }
  const hull=corners(b),lines:string[]=[],cells:{html:string,dist:number}[]=[],range=new Set(reach)
  const top=(i:number)=>{
   const r=recipes[tile(b,i)]
   return r.ground||r.across?landLevel+(r.lift??0):seaLevel
  }
  for(let i=0;i<gridSize(b);i++){
   const [x,z]=point(b,i),y=top(i)
   const pts=hull.map(([u,v])=>screen(x+u,y,z+v).join(',')).join(' ')
   const fill=marks.has(i)?'#ffd064ae':visible&&range.has(i)?'#5fffdb46':'transparent'
   const edge=marks.has(i)?'#ffd367':visible&&range.has(i)?'#90f4dcaa':guide?'#ecfaff38':'none'
   const p=new T.Vector3(x,y,z).multiplyScalar(b.metres).applyMatrix4(this.camera.matrixWorldInverse)
   if(p.z>-.5)continue
   cells.push({html:'<polygon points="'+pts+'" data-cell="'+i+'" stroke="'+edge+'" fill="'+fill+'"/>',dist:p.z})
  }
  if(visible&&path.length){
   const pts=path.map(i=>{
    const [x,z]=point(b,i)
    return screen(x,top(i),z).join(',')
   })
   lines.push('<g pointer-events="none">')
   for(const [w,col] of [[7,'#17363d'],[3.4,'#ffdc78']]){
    lines.push('<polyline stroke-linejoin="round" fill="none" stroke="'+col+'" stroke-width="'+w+'" points="'+pts.join(' ')+'"/>')
   }
   for(const p of pts)lines.push('<circle cx="'+p.split(',')[0]+'" cy="'+p.split(',')[1]+'" r="3" fill="#ffedac"/>')
   lines.push('</g>')
  }
  this.svg.innerHTML=cells.sort((a,b)=>a.dist-b.dist).map(v=>v.html).join('')+lines.join('')
 }
}
