import { useEffect, useRef, useState } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { buildView, Cache, type SceneView } from '../../renderer/set.js'
import { type Media } from '../../renderer/library.js'
import { horizontal, traceSight, traversalSchema, walker, type Compiled, type Obstacle, type XZ } from '../../sdk/index.js'
import type { Pins, Result, ViewMode } from './probe.js'
import { activeRoute, clearLayer, collisionLayer, footArc, footPosition, routeLayer } from './SceneLayers.js'
import { contactShadow, makeSceneCache } from './SceneCache.js'
import { createWalkPlayback, makeTraveller, type WalkFrame } from './traveller.js'

export type SceneProps={
  site:Compiled,media:Media,pins:Pins,result?:Result,mode:ViewMode,collision:boolean,span:number,
  center:XZ,flip:boolean,highlight?:string,original?:Obstacle,disabled:boolean,onPick:(p:XZ)=>void,
  onBuilding?:(id:string)=>void,
  run:{id:number,kind:'direct'|'route'}|null,onTravel:(state:WalkFrame['status'])=>void,onFallback:()=>void,
}

type Engine=ReturnType<typeof createScene>
type ReadyState='loading'|'ready'|'error'
type ReportStatus=(state:ReadyState,error?:unknown)=>void

/** Rendering is demand driven. Retain the two most recent worlds so the
 * player can compare a proposal from the same camera without a rebuild. */
function createScene(canvas:HTMLCanvasElement,label:HTMLSpanElement,pickNotice:HTMLSpanElement,getProps:()=>SceneProps,status:ReportStatus){
  const gl=new T.WebGLRenderer({canvas,antialias:false,stencil:true,alpha:false,powerPreference:'low-power'})
  gl.setPixelRatio(Math.min(devicePixelRatio,1))
  gl.toneMapping=T.ACESFilmicToneMapping
  gl.outputColorSpace=T.SRGBColorSpace
  gl.shadowMap.enabled=true
  gl.shadowMap.type=T.PCFShadowMap
  const camera=new T.PerspectiveCamera(45,1,.04,4000)
  const orbit=new OrbitControls(camera,canvas)
  orbit.maxPolarAngle=Math.PI*.47
  orbit.minDistance=2
  orbit.maxDistance=4000
  orbit.enableDamping=false
  orbit.mouseButtons={LEFT:T.MOUSE.ROTATE,RIGHT:T.MOUSE.PAN,MIDDLE:T.MOUSE.DOLLY}
  const cache=new Cache(),actor=makeTraveller()
  const contact=contactShadow(),frameCache=makeSceneCache(gl,canvas,actor.root,contact)
  // The character and scene load concurrently. show() handles its error
  // together with the world even if the asset finishes first.
  void actor.ready.catch(()=>{})
  const worldCache=new Map<Compiled['world'],SceneView>()
  const loading=new Set<Promise<SceneView>>()
  const decoration=new T.Group()
  let view:SceneView|undefined, disposed=false,generation=0
  let hulls:T.Group|undefined,paths:T.Group|undefined,footprint:ReturnType<typeof footArc>|undefined
  let raf=0,previousMs:number|undefined,settle=0,playing:ReturnType<typeof createWalkPlayback>|undefined
  let actual:WalkFrame|undefined,anchor='',selection='',cameraKey='',queued:number|undefined
  let framing=''
  let lastCenter:XZ|undefined
  const preferredDirection=new T.Vector3()
  let renderState:ReadyState='loading',selectedId:string|undefined
  const ray=new T.Raycaster();ray.firstHitOnly=true
  const eventScope=new AbortController(),opts={signal:eventScope.signal}
  const dirty=()=>{if(!disposed&&!raf)raf=requestAnimationFrame(draw)}
  orbit.addEventListener('change',()=>{label.hidden=true;dirty()})
  const restore=()=>{
    renderState='error';canvas.dataset.ready='false'
    status('error','显图设备已重置，请重新打开三维场景。')
  }
  canvas.addEventListener('webglcontextlost',restore,opts)
  function aim(force=false){
    const p=getProps()
    const tour=p.run?.kind==='route'&&p.result?.rules.traversal?.mode==='paths'
    const base=[p.center[0],p.center[1],p.span,p.site.world.id,tour].join('/'),frame=base+'/'+p.flip
    if(!force&&frame===cameraKey&&lastCenter===p.center)return
    lastCenter=p.center
    cameraKey=frame
    const [x,z]=p.center
    const y=p.site.ground.floor(p.center,p.site.ground.height(p.center))+walker.height*.54
    const overview=T.MathUtils.smoothstep(p.span,15,46)
    const elevation=tour?4:T.MathUtils.lerp(.22,1.24,overview)
    const distance=Math.max(6.5,p.span*.72/Math.min(1,camera.aspect))
    orbit.target.set(x,y,z)
    const a=p.pins[0],b=p.pins[p.mode==='share'?2:1]
    const forward=a&&b?new T.Vector3(b[0]-a[0],0,b[1]-a[1]).normalize():new T.Vector3(1,0,0)
    if(!forward.lengthSq())forward.set(1,0,0)
    const side=new T.Vector3(-forward.z,0,forward.x)
    function fromSide(sign:number,lead=-.56){
      return forward.clone().multiplyScalar(lead).addScaledVector(side,sign).setY(elevation).normalize()
    }
    let direction=tour?fromSide(1,0):fromSide(1)
    if(framing===base){
      direction.copy(preferredDirection)
    }else if(!tour&&a&&b&&overview<1){
      const start=new T.Vector3(...footPosition(p.site,a));start.y+=walker.height*.77
      // Keep the approach visible. A pending route calculation must not
      // decide which side the camera sees when the scene finishes loading.
      const approach=start.clone().lerp(orbit.target,.6)
      const probes=[start,approach,approach.clone().add(new T.Vector3(0,-walker.height*.4,0)),
        orbit.target.clone().add(new T.Vector3(0,.35,0))]
      const score=(d:T.Vector3)=>{
        const eye=orbit.target.clone().addScaledVector(d,distance).toArray()
        return probes.reduce((n,v)=>n+Number(!!traceSight(p.site,v.toArray(),eye,.36)),0)
      }
      let best=score(direction)
      for(const other of [fromSide(1,.56),fromSide(-1),fromSide(-1,.56)]){
        if(!best)break
        const n=score(other)
        if(n<best){best=n;direction=other}
      }
    }
    preferredDirection.copy(direction);framing=base
    if(p.flip){direction.x*=-1;direction.z*=-1}
    camera.position.copy(orbit.target).addScaledVector(direction,distance)
    camera.far=Math.max(150,8*p.site.world.terrain.span,4*distance)
    camera.updateProjectionMatrix()
    orbit.update()
    dirty()
  }
  const resize=()=>{
    const {width,height}=canvas.getBoundingClientRect()
    if(!width||!height)return
    camera.aspect=width/height;camera.updateProjectionMatrix()
    // Limit software fill rate. Mouse coordinates use CSS pixels.
    const scale=Math.min(1,1080/width,740/height)
    gl.setSize(Math.round(width*scale),Math.round(height*scale),false)
    dirty()
  }
  const observer=new ResizeObserver(resize);observer.observe(canvas)
  resize();aim(true)
  let down:{id:number,x:number,y:number}|undefined
  let noticeTimer=0
  function rejectPick(text:string){
    pickNotice.textContent=text;pickNotice.hidden=false
    window.clearTimeout(noticeTimer)
    noticeTimer=window.setTimeout(()=>{pickNotice.hidden=true},3600)
  }
  canvas.addEventListener('pointerdown',e=>{
    label.hidden=true
    if(e.button===0)down={id:e.pointerId,x:e.clientX,y:e.clientY}
  },opts)
  canvas.addEventListener('pointercancel',()=>{down=undefined},opts)
  canvas.addEventListener('pointerup',e=>{
    const last=down;down=undefined
    if(!view||renderState!=='ready'||getProps().disabled||!last||last.id!==e.pointerId||
      Math.hypot(last.x-e.clientX,last.y-e.clientY)>5)return
    const r=canvas.getBoundingClientRect()
    ray.setFromCamera(new T.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera)
    const hit=ray.intersectObject(view.root,true).find(h=>{
      if(h.object.userData.detail||!(h.object instanceof T.Mesh))return false
      let obj:T.Object3D|null=h.object
      while(obj){if(!obj.visible||obj===decoration)return false;obj=obj.parent}
      return true
    })
    const onBuilding=getProps().onBuilding
    if(!hit)return rejectPick(onBuilding?'请点一栋房屋。':'请点场景里的地面。')
    const at=horizontal(hit.point.toArray())
    if(Math.max(Math.abs(at[0]),Math.abs(at[1]))>view.site.world.terrain.span/2)
      return rejectPick('这里超出了地图边缘。')
    // A roof or foreground canopy obscures the ground beneath it. Retain
    // the visible hit and require a walkable surface on the selected floor.
    let owner:T.Object3D|null=hit.object
    let id:string|undefined=hit.instanceId===undefined?undefined:owner.userData.ids?.[hit.instanceId]
    while(owner&&!id){id=owner.userData.id;owner=owner.parent}
    const n=id?view.site.byId.get(id):undefined
    if(onBuilding){
      if(n?.body.kind!=='building')return rejectPick('请点一栋房屋。')
      pickNotice.hidden=true
      onBuilding(n.id)
      return
    }
    const supported=hit.object===view.land.mesh||hit.object.userData.groundPick||
      n?.body.kind==='path'&&['road','stairs','bridge'].includes(n.body.use)||n?.body.kind==='building'
    const floor=footPosition(view.site,at)[1]
    const normal=hit.face?.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld))
    if(!supported||!normal||normal.y<=.05||Math.abs(hit.point.y-floor)>.16)
      return rejectPick(n?.name?'「'+n.name+'」挡着落点。转个角度，再点地面。':'请点可以落脚的地面或桥面。')
    pickNotice.hidden=true
    getProps().onPick(at)
  },opts)
  canvas.addEventListener('pointerleave',()=>{label.hidden=true},opts)
  let lastHover=0
  canvas.addEventListener('pointermove',e=>{
    if(e.buttons||!selectedId||!getProps().collision||!view||renderState!=='ready'){
      label.hidden=true;return
    }
    if(e.timeStamp-lastHover<70)return
    lastHover=e.timeStamp
    const r=canvas.getBoundingClientRect()
    ray.setFromCamera(new T.Vector2(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height),camera)
    const box=view.boxes.get(selectedId)
    if(box&&!ray.ray.intersectsBox(box)){label.hidden=true;return}
    const hit=ray.intersectObject(view.root,true).find(h=>h.object instanceof T.Mesh&&!h.object.userData.detail)
    let owner:T.Object3D|null=hit?.object??null
    let id=hit?.instanceId===undefined?undefined:owner?.userData.ids?.[hit.instanceId]
    while(owner&&!id){id=owner.userData.id;owner=owner.parent}
    label.hidden=id!==selectedId
    if(!label.hidden){
      label.textContent=view.site.byId.get(selectedId)?.name??'障碍物'
      label.style.left=(e.clientX-r.left)+'px';label.style.top=(e.clientY-r.top-8)+'px'
    }
  },opts)
  function draw(ms:number){
    raf=0
    if(disposed||renderState!=='ready'||!view)return
    const p=getProps()
    if(playing){
      // Simulation elapsed time excludes background-tab suspension.
      const dt=document.hidden?0:Math.min(.5,(ms-(previousMs??ms))*.001)
      previousMs=ms
      actual=playing.step(dt)
      actor.pose(actual.feet,actual.yaw,actual.moved,dt)
      canvas.dataset.feet=JSON.stringify(actual.feet)
      if(actual.status!=='walking'){
        playing=undefined;settle=.24
        canvas.dataset.travel=actual.status
        p.onTravel(actual.status)
      }
    }else if(settle>0&&actual){
      const dt=Math.min(settle,(ms-(previousMs??ms))*.001)
      actor.pose(actual.feet,actual.yaw,0,dt)
      settle-=dt;previousMs=ms
    }
    const scene=view.scene
    if(decoration.parent!==scene)scene.add(decoration)
    contact.visible=actor.root.visible
    if(footprint)footprint.visible=p.collision
    if(contact.visible){
      const {x,y,z}=actor.root.position,epsilon=.14
      const h=(u:number,v:number)=>p.site.ground.floor([u,v],y)
      const dx=h(x+epsilon,z)-h(x-epsilon,z),dz=h(x,z+epsilon)-h(x,z-epsilon)
      const normal=new T.Vector3(Math.abs(dx)<.28?-dx:0,2*epsilon,Math.abs(dz)<.28?-dz:0).normalize()
      contact.position.set(x,y+.015,z)
      contact.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),normal)
    }
    camera.updateMatrixWorld(true)
    const projection=new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    canvas.dataset.camera=JSON.stringify({eye:camera.position.toArray(),target:orbit.target.toArray(),up:camera.up.toArray(),
      fov:camera.fov,aspect:camera.aspect,near:camera.near,far:camera.far,viewProjection:projection.elements})
    canvas.dataset.view=p.collision?'collision':'scene'
    gl.toneMappingExposure=view.lighting.exposure
    try{
      frameCache.render(scene,camera,projection,view.water,cache.clock.value)
    }catch(error){
      renderState='error';playing=undefined;canvas.dataset.ready='false';status('error',error)
      return
    }
    canvas.dataset.ready='true'
    canvas.dataset.drawCalls=String(gl.info.render.calls)
    canvas.dataset.drawTriangles=String(gl.info.render.triangles)
    if(playing||settle>0)dirty()
  }
  decoration.add(actor.root,contact)
  actor.root.visible=false
  function replaceModel(next:SceneView){
    frameCache.invalidate()
    view=next;anchor='';selection='';actual=undefined;playing=undefined;queued=undefined;settle=0
    view.lighting.sun.shadow.mapSize.set(1024,1024)
    view.scene.updateMatrixWorld(true)
    renderState='ready'
    sync()
    dirty();status('ready')
  }
  async function show(site:Compiled,media:Media){
    const ticket=++generation
    renderState='loading';canvas.dataset.ready='false'
    status('loading');label.hidden=true
    playing=undefined
    try{
      const known=worldCache.get(site.world)
      if(known){
        await actor.ready
        if(ticket!==generation||disposed)return
        worldCache.delete(site.world);worldCache.set(site.world,known)
        replaceModel(known)
        return
      }
      const build=buildView(site,cache,media,false)
      loading.add(build)
      let next:SceneView
      try{next=await build}finally{loading.delete(build)}
      if(ticket!==generation||disposed){next.dispose();return}
      worldCache.set(site.world,next)
      await actor.ready
      if(ticket!==generation||disposed)return
      replaceModel(next)
      while(worldCache.size>2){
        const old=worldCache.entries().next().value!
        worldCache.delete(old[0]);decoration.removeFromParent();old[1].dispose()
      }
    }catch(e){
      if(ticket!==generation||disposed)return
      renderState='error';canvas.dataset.ready='false';status('error',e)
    }
  }
  let lastLayer:unknown[]=[],lastDebug:unknown[]=[]
  function sync(){
    const p=getProps()
    if(!view||view.site.world!==p.site.world||renderState!=='ready')return
    aim()
    const {row,journey}=activeRoute(p.result,p.mode)
    const feetKey=[...p.pins.flat().map(x=>String(x)),p.mode].join('/')
    if(anchor!==feetKey||!selection){
      anchor=feetKey;selection='set'
      playing=undefined;actual=undefined;settle=0;canvas.dataset.travel='idle'
      const origin=p.pins[0]
      actor.root.visible=!!origin
      if(origin){
        const feet=footPosition(view.site,origin),to=p.pins[p.mode==='share'?2:1]
        const yaw=to?Math.atan2(to[0]-feet[0],to[1]-feet[2]):Math.PI
        actor.pose(feet,yaw,0,1);canvas.dataset.feet=JSON.stringify(feet)
      }else delete canvas.dataset.feet
    }
    const showRoute=p.mode!=='pass'||p.run?.kind==='route'
    const showHit=p.collision||p.run?.kind!=='route'&&actual?.status==='blocked'
    const layerInputs=[view,p.pins,p.result,p.mode,p.original,showRoute,showHit]
    if(layerInputs.some((x,i)=>x!==lastLayer[i])){
      frameCache.invalidate()
      if(paths){paths.removeFromParent();clearLayer(paths)}
      paths=routeLayer(p.site,p.pins,p.result,p.mode,showRoute,showHit,p.original);decoration.add(paths)
      lastLayer=layerInputs
    }
    selectedId=p.highlight??row?.directFailure?.blocker
    const debugInputs=[view,p.pins,p.collision,selectedId,p.result?.rules.traversal?.radius]
    if(debugInputs.some((x,i)=>x!==lastDebug[i])){
      frameCache.invalidate();label.hidden=true
      if(hulls){hulls.removeFromParent();clearLayer(hulls)}
      if(footprint){footprint.removeFromParent();footprint.geometry.dispose();footprint.material.dispose();footprint=undefined}
      if(p.collision){
        hulls=collisionLayer(view,p.pins,selectedId);decoration.add(hulls)
        footprint=footArc(traversalSchema.parse(p.result?.rules.traversal??{}).radius);contact.add(footprint)
      }else hulls=undefined
      lastDebug=debugInputs
    }
    if(!p.run){playing=undefined;queued=undefined}
    else if(p.run.id!==queued&&row){
      queued=p.run.id
      const points=p.run.kind==='direct'?[row.start,row.end]:journey?.points
      if(points?.length){
        playing=createWalkPlayback(view.site,points,p.result?.rules.traversal)
        actual=playing.state;previousMs=undefined
        actor.pose(actual.feet,actual.yaw,0,1)
        canvas.dataset.travel='walking';p.onTravel('walking')
      }else{
        playing=undefined;canvas.dataset.travel='blocked';p.onTravel('blocked')
      }
    }
    dirty()
  }
  function dispose(){
    disposed=true;generation++
    if(raf)cancelAnimationFrame(raf)
    window.clearTimeout(noticeTimer);observer.disconnect();eventScope.abort();orbit.dispose()
    actor.dispose();decoration.removeFromParent();clearLayer(decoration)
    for(const scene of worldCache.values())scene.dispose()
    worldCache.clear()
    void Promise.allSettled([...loading]).then(()=>cache.dispose())
    frameCache.dispose();gl.dispose();gl.forceContextLoss()
  }
  return {show,sync,dispose}
}

export function PlayScene(props:SceneProps){
  const canvas=useRef<HTMLCanvasElement>(null),label=useRef<HTMLSpanElement>(null),notice=useRef<HTMLSpanElement>(null)
  const latest=useRef(props);latest.current=props
  const engine=useRef<Engine>(undefined)
  const [state,setState]=useState<ReadyState>('loading'),[message,setMessage]=useState('')
  useEffect(()=>{
    const report:ReportStatus=(s,e)=>{setState(s);setMessage(e instanceof Error?e.message:e?String(e):'')}
    try{engine.current=createScene(canvas.current!,label.current!,notice.current!,()=>latest.current,report)}
    catch(e){report('error',e)}
    return ()=>{engine.current?.dispose();engine.current=undefined}
  },[])
  useEffect(()=>{void engine.current?.show(props.site,props.media)},[props.site,props.media])
  useEffect(()=>{engine.current?.sync()})
  return <div aria-label="场景试走" data-scene-state={state} style={{position:'absolute',inset:0,overflow:'hidden',background:'#466061'}}>
    <canvas ref={canvas} aria-label="三维场景" style={{width:'100%',height:'100%',display:'block',touchAction:'none',cursor:props.disabled?'default':'crosshair'}}/>
    <span ref={label} hidden style={{position:'absolute',transform:'translate(-50%,-100%)',pointerEvents:'none',borderRadius:3,
      padding:'3px 8px',background:'#2a2925e8',color:'#f2dfc8',fontSize:12,whiteSpace:'nowrap'}}/>
    <span ref={notice} role="status" hidden style={{position:'absolute',left:'50%',top:'22%',transform:'translate(-50%,-50%)',
      background:'#21383af2',color:'#fff',padding:'7px 12px',borderRadius:6,pointerEvents:'none'}}/>
    {state!=='ready'&&<div role="status" style={{position:'absolute',top:'45%',left:'50%',transform:'translate(-50%,-50%)',
      background:'#152a30ec',color:'white',padding:'12px 18px',borderRadius:10,maxWidth:'80%'}}>
      {state==='loading'?'正在打开场景…':<>三维场景暂时无法显示。{message}<button onClick={props.onFallback}>查看俯视图</button></>}
    </div>}
  </div>
}
