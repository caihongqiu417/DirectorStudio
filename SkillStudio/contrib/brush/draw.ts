import * as T from 'three'
import {contourDocument,previewContour,affectedByContour,containsPoint,liftAt,type ContourDocument,type ContourEdit,type ContourLayer,type PlanePoint} from './contours'
import {readSketch} from './sketch'
import {createStage} from './stage'

const el=<E extends HTMLElement>(id:string)=>document.getElementById(id) as E
const world=el<HTMLCanvasElement>('world'),ink=el<HTMLCanvasElement>('ink'),ctx=ink.getContext('2d')!
const clock=el<HTMLInputElement>('clock'),tool=el<HTMLSelectElement>('tool'),list=el<HTMLSelectElement>('object')
const words=el<HTMLTextAreaElement>('words'),note=el('note'),angle=el<HTMLSelectElement>('angle')
const scene=new T.Scene(),cam=new T.PerspectiveCamera(38,world.width/world.height,.08,50)
const renderer=new T.WebGLRenderer({canvas:world,antialias:true,preserveDrawingBuffer:true})
renderer.setClearColor(0x192a34)
scene.add(new T.GridHelper(14,28,0x547078,0x314852))
const feet:PlanePoint[]=[[-1.65,0],[.4,.35],[1.85,-.25]]
const actors=await createStage(scene,feet)
const group=new T.Group();scene.add(group)
const ray=new T.Raycaster(),up=new T.Vector3(0,1,0)
let accepted:ContourDocument={format:'skillstudio/contours@1',layers:[]}
let current=accepted,selected='',playing=false,epoch=0
const meshes=new Map<string,T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>>()
const rims=new Map<string,T.Line<T.BufferGeometry,T.LineBasicMaterial>>()
const ranges=new Map<string,T.LineLoop<T.BufferGeometry,T.LineBasicMaterial>>()
const seconds=()=>Number(clock.value)/30
const layer=()=>current.layers.find(l=>l.id===selected)
function stop(){playing=false;el('playback').textContent='播放'}
function render(){
  cam.position.set(0,angle.selectedIndex?5.2:5.6,angle.selectedIndex?-5.9:5.9)
  cam.lookAt(0,.5,0);cam.updateMatrixWorld()
  const t=seconds()
  const heights=feet.map((foot,i)=>i?Math.max(0,...current.layers.map(l=>liftAt(l,foot,t))):0)
  actors.sample(t,false,heights)
  for(const l of current.layers){
    const mesh=meshes.get(l.id)!,rim=rims.get(l.id)!
    const field=l.kind==='field'
    mesh.position.set(field?0:feet[0][0],field?.015:1.02,field?0:feet[0][1])
    mesh.rotation.y=field?0:t*l.spin
    mesh.visible=!field||t<=l.wait+.55
    mesh.material.opacity=field?(t<=l.wait?.32:.17):1
    rim.visible=mesh.visible;rim.position.copy(mesh.position);rim.rotation.copy(mesh.rotation)
    rim.material.color.set(l.id===selected?0xffd58d:field?0x55e5c9:0xa2caeb)
    const range=ranges.get(l.id);if(range)range.visible=l.id===selected
  }
  renderer.render(scene,cam)
  const focus=layer()
  const targets=focus?feet.flatMap((foot,i)=>i&&affectedByContour(focus,foot,feet[0])?[i+1]:[]):[]
  el('members').textContent=focus?'选中范围内的演员 · '+(targets.join('、')||'无'):''
  el('time').textContent=clock.value+' 帧'
  el('castStatus').textContent=actors.rootHeights().map((h,i)=>(i?'演员 '+(i+1):'施法者')+' ↑ '+h.toFixed(2)+' m').join('　')
}
function sync(){
  for(const obj of group.children.slice()){
    const m=obj as T.Mesh<T.BufferGeometry,T.Material>;m.geometry.dispose();m.material.dispose();group.remove(m)
  }
  meshes.clear();rims.clear();ranges.clear()
  list.replaceChildren(new Option('未选中',''))
  for(const [i,l] of current.layers.entries()){
    const field=l.kind==='field',line=l.kind==='stroke',shape=new T.Shape(l.outline.map(([x,z])=>new T.Vector2(x,-z)))
    const thick=field?.009:.065
    const path=new T.CurvePath<T.Vector3>()
    if(line)for(let i=1;i<l.outline.length;i++){
      const [x,z]=l.outline[i-1],[nx,nz]=l.outline[i]
      path.add(new T.LineCurve3(new T.Vector3(x,0,z),new T.Vector3(nx,0,nz)))
    }
    const geom=line?new T.TubeGeometry(path,Math.max(64,l.outline.length*2),.035,8):
      new T.ExtrudeGeometry(shape,{depth:thick,bevelEnabled:false}).rotateX(-Math.PI/2)
    const mesh=new T.Mesh(geom,new T.MeshStandardMaterial({color:field?0x3bb89b:0x9dbade,
      roughness:.64,transparent:field,depthWrite:!field,side:T.DoubleSide}))
    const Line=line?T.Line:T.LineLoop
    const rim=new Line(new T.BufferGeometry().setFromPoints(l.outline.map(([x,z])=>new T.Vector3(x,line?.036:thick+.005,z))),
      new T.LineBasicMaterial())
    mesh.userData.contourId=l.id;meshes.set(l.id,mesh);rims.set(l.id,rim);group.add(mesh,rim)
    if(l.kind==='prop'){
      const ps=Array.from({length:80},(_,k)=>new T.Vector3(feet[0][0]+Math.cos(k*Math.PI/40)*l.radius,.018,feet[0][1]+Math.sin(k*Math.PI/40)*l.radius))
      const circle=new T.LineLoop(new T.BufferGeometry().setFromPoints(ps),new T.LineBasicMaterial({color:0x657f91}))
      ranges.set(l.id,circle);group.add(circle)
    }
    list.add(new Option((field?'地面范围':line?'立体线':'旋转道具')+' '+(i+1),l.id))
  }
  if(!layer())selected=''
  list.value=selected
  const l=layer()
  for(const key of ['spin','radius'] as const){
    const input=el<HTMLInputElement>(key);input.disabled=l?.kind!=='prop';input.value=l?String(l[key]):''
  }
  el<HTMLButtonElement>('applyParams').disabled=l?.kind!=='prop'
  el<HTMLButtonElement>('confirm').disabled=el<HTMLButtonElement>('revert').disabled=current===accepted
  render()
}
function preview(edit?:ContourEdit){
  const next=previewContour(current,{selectedId:selected,frame:Number(clock.value),fps:30,text:words.value,edit})
  current=next.document;selected=next.id;words.value='';sync()
  note.textContent='已在第 '+clock.value+' 帧预览，可继续修改、采用或取消。'
}
function attempt(f:()=>void){try{f()}catch(e){note.textContent=e instanceof Error?e.message:String(e)}}
function pixels(e:PointerEvent):PlanePoint{
  const r=ink.getBoundingClientRect();return [(e.clientX-r.left)*ink.width/r.width,(e.clientY-r.top)*ink.height/r.height]
}
function cast(p:PlanePoint){
  ray.setFromCamera(new T.Vector2(2*p[0]/ink.width-1,1-2*p[1]/ink.height),cam)
}
function visibleID(p:PlanePoint){
  cast(p)
  const opaque=scene.children.filter(c=>c!==group&&c.isObject3D&&c.type!=='GridHelper')
  const hits=ray.intersectObjects([...Array.from(meshes.values()).filter(m=>m.visible),...opaque],true)
  return hits[0]?.object.userData.contourId as string|undefined
}
function project(p:T.Vector3):PlanePoint{const q=p.clone().project(cam);return [(q.x+1)*ink.width/2,(1-q.y)*ink.height/2]}
function pick(ps:PlanePoint[]){
  const ids=new Set<string>()
  if(ps.length<4){const id=visibleID(ps[0]);if(id)ids.add(id)}
  else{
    for(const l of current.layers){
      const mesh=meshes.get(l.id)!
      if(l.kind==='stroke'){
        for(let i=1;i<l.outline.length;i++){
          const a=l.outline[i-1],b=l.outline[i]
          const p=project(mesh.localToWorld(new T.Vector3((a[0]+b[0])/2,.032,(a[1]+b[1])/2)))
          if(containsPoint(ps,p)&&visibleID(p)===l.id){ids.add(l.id);break}
        }
        continue
      }
      const tris=T.ShapeUtils.triangulateShape(l.outline.map(([x,z])=>new T.Vector2(x,z)),[])
      for(const triangle of tris){
        const center=new T.Vector3(0,l.kind==='field'?.01:.066,0)
        for(const i of triangle){center.x+=l.outline[i][0]/3;center.z+=l.outline[i][1]/3}
        const p=project(mesh.localToWorld(center))
        if(containsPoint(ps,p)&&visibleID(p)===l.id){ids.add(l.id);break}
      }
    }
    // A small lasso can lie completely within one large face.
    const center:PlanePoint=[ps.reduce((s,p)=>s+p[0],0)/ps.length,ps.reduce((s,p)=>s+p[1],0)/ps.length]
    if(containsPoint(ps,center)){const id=visibleID(center);if(id)ids.add(id)}
  }
  if(ids.size!==1)throw Error(ids.size?'圈中多个对象，请点选一个或使用当前对象列表':'未圈中可见对象')
  selected=[...ids][0];tool.value='edge';sync();note.textContent='已选中，可从边缘一点画到另一点，只替换这段边缘。'
}
let gesture:{pointer:number;ps:PlanePoint[];mode:string;doc:ContourDocument;id:string;frame:string;matrix:T.Matrix4;height:number}|undefined
ink.onpointerdown=e=>{
  if(gesture||!e.isPrimary||e.button!==0)return
  stop();render()
  const mode=tool.value,l=layer(),modifying=mode==='edge'||mode==='reshape'
  if(modifying&&!l){note.textContent='请先点选或圈选一个对象';return}
  const field=modifying?l?.kind==='field':mode==='field'
  const matrix=modifying?meshes.get(selected)!.matrixWorld.clone():
    new T.Matrix4().makeRotationY(mode==='prop'?2.4*seconds():0).setPosition(field?0:feet[0][0],field?.015:1.02,field?0:feet[0][1])
  const height=matrix.elements[13]+(field?.009:(modifying?l?.kind:mode)==='stroke'?0:.065)
  gesture={pointer:e.pointerId,ps:[pixels(e)],mode,doc:current,id:selected,frame:clock.value,matrix:matrix.invert(),height}
  ink.setPointerCapture(e.pointerId)
}
ink.onpointermove=e=>{
  if(!gesture||e.pointerId!==gesture.pointer)return
  const p=pixels(e),last=gesture.ps.at(-1)!
  if(Math.hypot(p[0]-last[0],p[1]-last[1])<2||gesture.ps.length>=384)return
  gesture.ps.push(p);ctx.strokeStyle='#ffdeb1';ctx.lineWidth=2.5;ctx.beginPath();ctx.moveTo(...last);ctx.lineTo(...p);ctx.stroke()
}
function clearInk(){gesture=undefined;ctx.clearRect(0,0,ink.width,ink.height)}
ink.onpointercancel=clearInk;ink.onlostpointercapture=clearInk
ink.onpointerup=e=>attempt(()=>{
  const g=gesture;if(!g||g.pointer!==e.pointerId)return
  clearInk()
  if(g.doc!==current||g.id!==selected||g.frame!==clock.value||g.mode!==tool.value)throw Error('画面已改变，请重新落笔')
  const end=pixels(e);if(Math.hypot(end[0]-g.ps.at(-1)![0],end[1]-g.ps.at(-1)![1])>1)g.ps.push(end)
  if(g.mode==='pick'){pick(g.ps);return}
  const plane=new T.Plane(up,-g.height)
  const points=g.ps.map(p=>{cast(p);const w=ray.ray.intersectPlane(plane,new T.Vector3())
    if(!w)throw Error('该笔迹超出绘制平面');w.applyMatrix4(g.matrix);return [w.x,w.z] as PlanePoint})
  if(g.mode==='field'||g.mode==='prop'||g.mode==='stroke')preview({type:'create',kind:g.mode,points})
  else preview({type:g.mode==='edge'?'edge':'reshape',id:g.id,points})
})
list.onchange=()=>{stop();selected=list.value;sync()}
el('applyWords').onclick=()=>attempt(()=>preview())
el('applyParams').onclick=()=>attempt(()=>preview({type:'parameters',id:selected,values:{
  spin:el<HTMLInputElement>('spin').valueAsNumber,radius:el<HTMLInputElement>('radius').valueAsNumber}}))
el('confirm').onclick=()=>{accepted=current;sync();note.textContent='已采用，可保存作品'}
el('revert').onclick=()=>{current=accepted;words.value='';sync();note.textContent='已恢复上次采用的作品'}
el('download').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(accepted,null,2)]))
  const a=document.createElement('a');a.href=url;a.download='手绘作品.contours.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
el<HTMLInputElement>('upload').onchange=async e=>{
  const file=(e.target as HTMLInputElement).files?.[0];if(!file)return
  try{const parsed=contourDocument.parse(JSON.parse(await file.text()));stop();current=accepted=parsed;selected=parsed.layers[0]?.id??'';words.value='';sync();note.textContent='作品已重新打开'}
  catch(err){note.textContent=String(err)}
}
el<HTMLInputElement>('sketch').onchange=async e=>{
  const input=e.target as HTMLInputElement,file=input.files?.[0];if(!file)return
  stop();const base=current,id=selected,f=clock.value
  try{const points=await readSketch(file)
    if(current!==base||selected!==id||clock.value!==f)throw Error('作品已改变，请重新选择草图')
    preview({type:'create',kind:'prop',points})
  }catch(err){note.textContent=String(err)}finally{input.value=''}
}
el('playback').onclick=()=>{if(playing){stop();return}playing=true;epoch=performance.now()-seconds()*1000;el('playback').textContent='暂停'}
clock.oninput=()=>{stop();render()};angle.onchange=()=>{clearInk();render()}
function tick(now:number){if(playing){clock.value=String(Math.floor((now-epoch)*.03)%151);render()}requestAnimationFrame(tick)}
sync();note.textContent='在地面圈出范围，或选择旋转道具画出它的外轮廓。';requestAnimationFrame(tick)
