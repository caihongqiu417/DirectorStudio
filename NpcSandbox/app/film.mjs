import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {atmosphere} from './harbor.mjs'
import {ensemble} from './ensemble.mjs'
import {lens} from './lens.mjs'
import {cinema} from './cinema.mjs'
import {face} from './face.mjs'

const loader=new GLTFLoader()
const clamp=x=>Math.min(1,Math.max(0,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
const modes={approach:'Walking_A',retreat:'Walking_Backwards',guard:'Block',react:'Hit_B',skill:'Spellcast_Shoot'}
const names=['Mage','Rogue_Hooded','Knight','Barbarian']
async function character(i){
  const model=await loader.loadAsync('/app/cast/'+names[i]+'.glb')
  const body=model.scene
  const mixer=new T.AnimationMixer(body)
  const tracks={}
  for(const key of ['Idle','Interact',...Object.values(modes)]){
    const clip=T.AnimationClip.findByName(model.animations,key)
    const track=tracks[key]=mixer.clipAction(clip)
    track.play().paused=true
    track.weight=key==='Idle'?1:0
  }
  body.traverse(o=>{
    if(o.isMesh){
      o.visible=/_(Arm|Leg|Body|Head|Hat|Cape|Helmet)/.test(o.name)
      o.castShadow=o.visible
      o.frustumCulled=false
    }
  })
  const head=body.getObjectByName('head'),chest=body.getObjectByName('chest')
  const headBase=head.quaternion.clone(),chestBase=chest.quaternion.clone()
  function pose(t,motion,time,duration,speaking,watch){
    // PropertyMixer 跳过相同的轨道值。先撤掉上一帧附加的注视，否则静止的头骨会不断旋转。
    head.quaternion.copy(headBase)
    chest.quaternion.copy(chestBase)
    const base=tracks.Idle
    for(const track of Object.values(tracks))track.weight=0
    base.time=(t+.34*i)%base.getClip().duration
    base.weight=1
    const key=modes[motion]||(motion==='speak'?'Interact':null)
    if(key){
      const track=tracks[key],len=track.getClip().duration
      const end=Math.min(duration,key==='Interact'?1.85:len*1.12)
      const weight=ease(time/.145)*ease((end-time)/.2)*(key==='Interact'?.54:1)
      // 原片第 9 帧掌心最远。本预览在 0.55 秒出手，给抬手和收手分别分配时间。
      const phase=motion==='skill'&&end>.6?
        (time<=.55?.30*time/.55:.30+.70*(time-.55)/(end-.55)):time/end
      track.time=clamp(phase)*(len-.001)
      track.weight=weight
      base.weight=1-weight
    }
    mixer.update(0)
    headBase.copy(head.quaternion)
    chestBase.copy(chest.quaternion)
    // 在采样后的骨骼局部空间叠加注视和说话节奏。每帧从原片重算，允许反向拖动。
    head.rotation.y+=watch*.17
    head.rotation.x+=Math.sin(t*2.45+i)*.026+speaking*(.05+.057*Math.sin(t*12))
    head.rotation.z+=.046*Math.sin(t*2+i)+speaking*.038
    chest.rotation.z+=speaking*.052*Math.sin(4*t)
  }
  return {body,pose,facial:face(body)}
}

// 以每帧 800 个样本计算口形，前后各看一帧以减少快速开合。
const levels=new WeakMap()
function mouth(c,frame){
  if(!c.pcm)return 0
  if(!levels.has(c)){
    const raw=atob(c.pcm)
    const samples=new DataView(Uint8Array.from(raw,s=>s.charCodeAt(0)).buffer)
    const result=new Float32Array(c.frames)
    for(let i=0;i<result.length;i++){
      let sum=0
      for(let k=i*1600;k<Math.min(raw.length,(i+1)*1600)-1;k+=2)sum+=samples.getInt16(k,true)**2
      result[i]=clamp(Math.sqrt(sum/800)/3800)
    }
    levels.set(c,result)
  }
  const v=levels.get(c)
  return .25*(v[frame-1]||0)+.55*(v[frame]||0)+.2*(v[frame+1]||0)
}

export async function film(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true})
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.2
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  const scene=new T.Scene(),cam=new T.PerspectiveCamera(32,16/9,.045,110)
  scene.add(cam)
  const vignette=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,depthTest:false,
    vertexShader:'varying vec2 st; void main(){st=uv-.5;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'varying vec2 st; void main(){gl_FragColor=vec4(.028,.012,.075,.32*smoothstep(.045,.48,dot(st,st)));}'
  }))
  vignette.frustumCulled=false;vignette.renderOrder=999
  cam.add(vignette)
  const set=atmosphere(scene)
  const shoot=lens(renderer)
  const [place,actors,epic]=await Promise.all([ensemble(scene,set.glow),Promise.all(names.map((_,i)=>character(i))),cinema(renderer,shoot)])
  for(const a of actors){
    scene.add(a.body)
    a.shadow=new T.Mesh(new T.PlaneGeometry(1.55,1.34),new T.MeshBasicMaterial({map:set.glow,color:0x090521,transparent:true,opacity:.83,depthWrite:false}))
    a.shadow.rotation.x=-Math.PI/2
    scene.add(a.shadow)
  }
  const magic=set.halo(0,0,0,1,0x67edff)
  const shine=new T.PointLight(0x55dfff,0,3.8)
  scene.add(shine)
  const rings=Array.from({length:4},(_,i)=>{
    const m=new T.Mesh(new T.TorusGeometry(1,.016+i*.003,6,64),new T.MeshBasicMaterial({
      color:0xa7faff,transparent:true,blending:T.AdditiveBlending,depthWrite:false}))
    scene.add(m)
    return m
  })
  const plane=new T.Vector3(),origin=new T.Vector3(),direction=new T.Vector3()
  const motes=new T.Points(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(new Float32Array(96*3),3)),
    new T.PointsMaterial({size:.14,map:set.glow,transparent:true,depthWrite:false,blending:T.AdditiveBlending}))
  motes.frustumCulled=false
  scene.add(motes)
  function effects(c,time,from,to,visible,style,hand){
    const burst=c.action==='skill',guard=c.action==='guard'
    const on=visible&&(burst||guard)&&time<1.38
    magic.visible=shine.visible=motes.visible=on
    for(const r of rings)r.visible=on
    if(!on)return
    const tint=style?Number.parseInt(style.color.slice(1),16):guard?0xffd682:c.skill==='amber-arc'?0xff9346:c.skill==='violet-bolt'?0xcd7cff:0x57dfff
    direction.subVectors(to,from).normalize()
    origin.copy(from).addScaledVector(direction,.59);origin.y=.92
    plane.copy(to).addScaledVector(direction,-.36);plane.y=1.02
    if(hand){
      origin.copy(hand).addScaledVector(direction,.095)
      plane.y=1.31
    }
    const progress=guard?0:ease((time-.55)/.30)
    const alpha=ease(time/.23)*ease((1.31-time)/.44)
    magic.position.lerpVectors(origin,plane,progress)
    magic.material.color.setHex(tint)
    magic.scale.setScalar((guard?.86:1.42+.61*Math.sin(time*9)**2)*alpha)
    shine.position.copy(magic.position)
    shine.color.setHex(tint)
    shine.intensity=alpha*(guard?1.4:3.5)
    const points=motes.geometry.attributes.position
    motes.material.color.setHex(tint)
    motes.material.opacity=alpha
    motes.position.copy(magic.position)
    for(let k=0;k<points.count;k++){
      const theta=2.39996*k+time*(k%3-1)*4
      const spread=(guard?.38:.12)+((k*19)%31)/120+ease((time-.77)*2)*.72
      const trail=burst&&time>.54?Math.min(1,(time-.54)*6)*(k%19)/24:.09
      points.setXYZ(k,Math.sin(theta)*spread-direction.x*trail,Math.cos(theta)*spread-.24*trail*trail,Math.cos(theta*3)*spread)
    }
    points.needsUpdate=true
    for(const [i,r] of rings.entries()){
      const size=guard?.52+i*.04:.13+.13*i+ease((time-.70)*2.35)*.48
      r.position.copy(magic.position).addScaledVector(direction,-.07*i)
      r.lookAt(plane.copy(r.position).add(direction))
      r.rotateX(.21*Math.sin(6*time+i*2))
      r.rotateY(.26*Math.cos(5*time+i*2))
      r.material.color.setHex(tint)
      r.scale.setScalar(size)
      r.material.opacity=alpha*(1-i*.13)
    }
  }
  function draw(take,frame,view='auto',spread=1){
    const w=canvas.width,h=canvas.height
    if(renderer.getSize(plane).x!==w||plane.y!==h)renderer.setSize(w,h,false)
    if(take.preview==='hero')return epic(take,frame,view,spread)
    const t=frame/take.fps
    const idx=Math.max(0,take.cues.findLastIndex(c=>frame>=c.frame))
    const c=take.cues[idx],dt=t-c.frame/take.fps,duration=c.frames/take.fps
    const ids=take.cast.map(p=>p.id)
    const a=ids.indexOf(c.actor),b=ids.indexOf(c.target)
    if(take.preview!=='figures'){
      for(const actor of actors)actor.body.visible=actor.shadow.visible=false
      const players=place(take,frame,spread,c,dt,duration)
      const {at:from,face,person}=players[a],{at:to,face:partner}=players[b]
      const hand=person.bones.wristR.getWorldPosition(new T.Vector3())
      effects(c,dt,from,to,view==='auto',take.library?.find(s=>s.id===c.skill),hand)
      set.update(t)
      const u=ease(dt/duration)
      const walking=['approach','retreat'].includes(c.action)
      const mode=view!=='auto'?view:c.camera&&c.camera!=='auto'?c.camera:
        (idx===0&&(duration<3.8||dt<duration*.55))||['skill','guard'].includes(c.action)||walking?'pair':'close'
      cam.aspect=w/h
      const mid=from.clone().lerp(to,.5)
      const reaction=(!c.camera||c.camera==='auto')&&c.tailFrames===24&&duration>1.95&&dt>=duration-1.28
      if(mode==='close'){
        const mark=reaction?to:from
        const side=(Math.sign(to.x-from.x)||1)*(reaction?-1:1)
        // Hold a single axis through the conversation. The camera is fixed to
        // the mark, not to every nod, so reactions read independently of the cut.
        const center=(reaction?players[b].person:person).eyeHeight
        const lens=reaction?.88:idx%3===2?1.14:1
        cam.fov=24
        cam.position.set(mark.x+side*(1.24-.13*u)*lens,center+.045+.14*(partner.y-face.y)*(reaction?-1:1),mark.z+(.91-.054*u)*lens)
        cam.lookAt(mark.x+side*.205,center-(reaction?.045:.076),mark.z+.016)
      }else if(mode==='pair'){
        const d=walking?4.49:Math.max(2.92,(from.distanceTo(to)+1)*1.15)
        cam.fov=29
        cam.position.set(mid.x+.31+.19*u,1.42,mid.z+d-.125*u)
        cam.lookAt(mid.x,walking?.99:1.232,mid.z)
      }else{
        const dist=Math.max(4.13,...players.map(p=>2.04*(Math.abs(p.at.x)+.43)+Math.abs(p.at.z)))
        cam.fov=30
        cam.position.set(0,1.24,mode==='reverse'?-dist:dist)
        cam.lookAt(0,.97,0)
      }
      cam.updateProjectionMatrix()
      vignette.visible=!['close','pair'].includes(mode)
      shoot(scene,cam,mode,mode==='close'?cam.position.distanceTo(reaction?partner:face):cam.position.distanceTo(mid))
      return idx
    }
    place(null)
    vignette.visible=true
    const positions=[[-1.56,0],[1.56,0],[-2.72,-1.28],[2.72,-1.28]].map(([x,z])=>new T.Vector3(x*spread,0,z))
    const headings=[1,-1,1,-1].map(s=>s*1.24)
    let canStep=false
    for(const beat of take.cues.slice(0,idx+1)){
      const p=ids.indexOf(beat.actor),q=ids.indexOf(beat.target)
      const at=(frame-beat.frame)/take.fps
      const v=direction.subVectors(positions[q],positions[p])
      const dist=v.length()
      if(dist<.01)continue
      v.normalize()
      const facing=Math.atan2(v.x,v.z)
      const turn=(id,angle)=>{const delta=angle-headings[id];headings[id]+=Math.atan2(Math.sin(delta),Math.cos(delta))*ease(at/.32)}
      turn(p,facing-Math.sign(v.x)*.22)
      turn(q,facing+Math.PI+Math.sign(v.x)*.22)
      const stride=beat.action==='approach'?Math.min(.87,Math.max(0,dist-1.44)):beat.action==='retreat'?-.8:0
      if(stride){
        const step=positions[p].clone().addScaledVector(v,stride)
        if(Math.abs(step.x)<3.4&&Math.abs(step.z)<1.7&&!positions.slice(0,ids.length).some((p0,j)=>j!==p&&step.distanceTo(p0)<1.1)){
          if(beat===c)canStep=true
          // 原地步行动作中每半周期换脚，承重段鞋尖约匀速向后移动。
          const u=clamp(at/1.195)
          const travel=u-.012*Math.sin(u*Math.PI*4)
          positions[p].lerp(step,travel)
          headings[p]+=Math.sign(v.x)*.22*ease(at/.17)*ease((1.2-at)/.17)
        }
      }
    }
    for(let i=0;i<actors.length;i++){
      const actor=actors[i],here=positions[i]
      actor.body.visible=actor.shadow.visible=i<ids.length
      if(!actor.body.visible)continue
      actor.body.position.copy(here)
      actor.shadow.position.set(here.x,.008,here.z)
      actor.body.rotation.y=headings[i]
      const respond=i===b&&c.action==='skill'&&dt>.74
      const action=i===a?(!canStep&&['approach','retreat'].includes(c.action)?'speak':c.action):respond?'guard':'listen'
      const level=i===a?mouth(c,frame-c.frame):0
      const speech=i===a&&c.text?ease(dt/.16)*ease((duration-dt)/.28)*(.35+.65*level):0
      actor.pose(t,action,respond?dt-.74:dt,respond?duration-.74:duration,speech,Math.sign(Math.sin(headings[i])))
      actor.facial(t,level)
    }
    const from=positions[a],to=positions[b]
    effects(c,dt,from,to,view==='auto',take.library?.find(s=>s.id===c.skill))
    set.update(t)
    const frac=clamp(dt/duration)
    const mode=view!=='auto'?view:c.camera&&c.camera!=='auto'?c.camera:
      idx===0||['skill','approach','retreat'].includes(c.action)?'pair':'close'
    const mid=from.clone().lerp(to,.5)
    cam.aspect=w/h
    cam.fov=32
    if(mode==='close'){
      // 正反打始终在同一侧，视线前方留出空间。
      const side=Math.sign(to.x-from.x)||1
      cam.position.set(from.x+side*(2.22+.12*frac),1.54+.07*Math.sin(frac*2),from.z+2.32-.24*frac)
      cam.lookAt(from.x+.25*side,1.33,from.z)
    }else if(mode==='pair'){
      const d=Math.max(5.96,(from.distanceTo(to)+1.65)*1.32)
      cam.position.set(mid.x+.53*Math.cos(.52*t),1.34+.15*Math.cos(.51*t),mid.z+d+.12*Math.cos(.7*t))
      cam.lookAt(mid.x,1.08,mid.z)
    }else{
      const dist=ids.length>2?8.1*spread:Math.max(6.6*spread,Math.max(...positions.slice(0,2).map(p=>Math.abs(p.x)))*2.4)
      cam.position.set(0,1.44,mode==='reverse'?-dist:dist)
      cam.lookAt(0,1.08,0)
    }
    cam.updateProjectionMatrix()
    renderer.render(scene,cam)
    return idx
  }
  return draw
}
