import { mountLocalStudio } from '../../../app/lookdev/local-light/standalone.js'
import type { NewNode, Op, View, XYZ } from '../../../sdk/index.js'
import { unpack } from '../../../renderer/surfaces.js'

const shot=(eye:XYZ,target:XYZ,fov=48):View=>({eye,target,fov,aspect:16/9})
const shots=[
  {name:'石廊入口',view:shot([2.9,1.93,4.5],[0,1.48,-.25])},
  {name:'走近石像',view:shot([1.78,1.68,2.65],[.04,1.48,-.16],52)},
  {name:'从展廊回看',view:shot([-1.6,1.7,-1.4],[.54,1.31,1.38],58)},
]
const box=(id:string,name:string,position:XYZ,width:number,height:number,depth:number,surface:'ashlar'|'slate'|'bronze'|'wood'):NewNode=>({
  id,name,position,body:{kind:'shape',shape:'box',width,height,depth,surface},snap:'absolute',
})
const objects:NewNode[]=[
  box('pavement','展廊铺石',[0,0,0],6.9,.14,4.1,'slate'),
  box('sill','石像台座',[0,.14,-.28],1.12,.26,.82,'ashlar'),
  {id:'figure',name:'石像',position:[0,.4,-.28],snap:'absolute',rotation:[0,23,0],body:{kind:'prop',asset:'statue',height:2.12}},
  box('west','围廊西墙',[-3.45,.14,0],.22,3.34,4.1,'ashlar'),
  box('pillar','木廊东柱',[3.3,.14,-1.8],.28,3.32,.28,'wood'),
  box('beam','檐下横梁',[0,3.38,1.56],6.94,.23,.24,'wood'),
  box('roof','悬挑平顶',[0,3.6,0],7.1,.2,4.12,'slate'),
  box('label','青铜铭牌',[.87,.14,.25],.42,.55,.12,'bronze'),
  {id:'seat',name:'廊外木椅',position:[-2.2,.14,1.13],snap:'absolute',rotation:[0,72,0],body:{kind:'prop',asset:'bench',height:.82}},
]
const gallery:Op[]=[
  {op:'info',values:{title:'石廊小展 · 闭馆前',cameras:shots,story:'廊檐下，一块小铭牌陪着石像。'}},
  {op:'terrain',values:{span:28,ground:'paving',cover:0}}, {op:'sky',values:{hour:17.55,azimuth:80,sun:.38,haze:.12,cloud:.45,wind:0}},
  ...objects.map((node):Op=>({op:'insert',node})),
]
document.body.style.margin='0'
const studio=await mountLocalStudio(document.getElementById('studio')!,{modelBase:location.origin})
const v=studio.viewport
const actions=document.querySelector('.ll-studio header div')!
const assemble=document.createElement('button')
assemble.textContent='搭建测试展廊'
assemble.onclick=async()=>{
  if(studio.session.world.nodes.length||studio.session.preview)return
  assemble.disabled=true
  try{await studio.stage(gallery,'搭建展廊');v.look(shots[0].view);v.draw()}
  finally{assemble.disabled=false}
}
const cameras=document.createElement('select')
cameras.ariaLabel='工程机位'
cameras.style.width='auto'
function updateCameras(){
  const selected=cameras.value
  cameras.replaceChildren(new Option('工程机位',''))
  const world=studio.session.preview?.world??studio.session.world
  for(const {name} of world.cameras)cameras.add(new Option(name,name))
  cameras.value=selected
  assemble.hidden=!!studio.session.world.nodes.length||!!studio.session.preview
}
cameras.onchange=()=>{
  const view=(studio.session.preview?.world??studio.session.world).cameras.find(c=>c.name===cameras.value)?.view
  if(view){v.look(view);v.draw()}
}
actions.prepend(assemble,cameras)
new MutationObserver(updateCameras).observe(document.querySelector('#ll-status')!,{childList:true,subtree:true,characterData:true})
updateCameras()

/** Test rig reads the same camera and render pass as mouse picking. */
function targetRect(id:string){
  const frame=v.measure(),key=frame.keys.indexOf(id)
  let xmin=frame.width,xmax=-1,ymin=frame.height,ymax=-1,n=0
  for(let i=0;i<frame.width*frame.height;i++){
    if(unpack(frame.id,i*4)!==key)continue
    const x=i%frame.width,y=Math.floor(i/frame.width)
    xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);n++
  }
  if(n<12)throw Error('机位看不到目标 '+id+' ('+n+' pixels)')
  return {left:xmin/frame.width,right:(xmax+1)/frame.width,top:ymin/frame.height,bottom:(ymax+1)/frame.height,count:n}
}
function picture(target:string){
  const f=v.measure(),k=f.keys.indexOf(target)
  const mask=document.createElement('canvas'),c=document.createElement('canvas')
  mask.width=c.width=f.width;mask.height=c.height=f.height
  const ctx=c.getContext('2d')!,m=mask.getContext('2d')!
  const previous=v.onPicture
  try{v.onPicture=src=>{ctx.drawImage(src,0,0,f.width,f.height);previous?.(src)};v.draw()}finally{v.onPicture=previous}
  const pixels=m.createImageData(f.width,f.height)
  for(let i=0;i<pixels.data.length;i+=4){
    const id=unpack(f.id,i),depth=unpack(f.depth,i)
    pixels.data[i]=+(k>=0&&id===k)*255
    pixels.data[i+1]=+(depth===0||depth>8000)*255
    pixels.data[i+2]=+(id>0)*255
    pixels.data[i+3]=255
  }
  m.putImageData(pixels,0,0)
  return {beauty:c.toDataURL(),mask:mask.toDataURL(),view:v.view()}
}
Object.assign(window,{localStudy:{studio,targetRect,picture}})
const replayQuery=new URLSearchParams(location.search)
if(replayQuery.get('rdc')==='1'){
  const data=await fetch('/replay.zaojing')
  if(!data.ok)throw Error('未配置本次验收的已确认工程')
  const input=document.querySelector<HTMLInputElement>('.ll-open input')!
  const dt=new DataTransfer()
  dt.items.add(new File([await data.blob()],'replay.zaojing'))
  input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}))
  while(input.disabled)await new Promise(ok=>setTimeout(ok,60))
  const world=studio.session.world
  const index=replayQuery.get('cameraIndex')
  const shot=index===null?world.cameras.find(c=>c.name==='收发台交班')??world.cameras[0]:
    world.cameras[Number(index)]
  if(!shot)throw Error('复播工程没有保存机位')
  // Pixel history in this replay can target the single-sample shading pass.
  // Ordinary previews and recorded comparisons use the viewport's native MSAA.
  if(replayQuery.get('samples')==='1'){
    v.film.target.dispose();v.film.target.samples=0
  }
  if(index!==null){
    // Match the measured workspace draw buffer, independent of Chrome's
    // native window chrome on capture and replay machines.
    Object.assign(document.querySelector<HTMLElement>('.ll-stage')!.style,
      {position:'fixed',inset:'0 auto auto 0',width:'876px',height:'726px',zIndex:'2'})
    await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)
  }
  v.look(shot.view);v.paused=true
  document.body.dataset.replayReady='true'
  const draw=()=>{v.draw();requestAnimationFrame(draw)}
  draw()
}
