import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {brocade} from './cloth.mjs'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {blockingAt} from '../sdk/blocking.mjs'
import {performanceAt} from '../sdk/performance.mjs'
import {choreograph} from '../sdk/director.mjs'
import {bindKinetics} from './kinetics.mjs'
import {dressHero,harborVariant,castLooks,bindFantasy} from './hero/index.mjs'
import {faceWeights} from './hero/facial.mjs'
import {bindSoles} from './boots.mjs'

const V=(...v)=>new T.Vector3(...v)
const X=V(1,0,0),Y=V(0,1,0),Z=V(0,0,1)
const world=o=>o.getWorldPosition(V())
const orient=o=>o.getWorldQuaternion(new T.Quaternion())
const ease=x=>(x=Math.min(1,Math.max(0,x)),x*x*(3-2*x))
const delta=(a,b)=>world(b).sub(world(a)).normalize()
const rotate=(o,q)=>o.quaternion.copy(orient(o.parent).invert().multiply(q))
function aim(bone,child,direction){
  const q=new T.Quaternion().setFromUnitVectors(delta(bone,child),direction.normalize())
  rotate(bone,q.multiply(orient(bone)))
}
function tilt(bone,x,y,z){
  const q=new T.Quaternion().setFromEuler(new T.Euler(x,y,z,'YXZ'))
  rotate(bone,q.multiply(orient(bone)))
}
function restHand(bones,s,sign,wrist,middle,open){
  // Derive the palm plane from the knuckles. Do not assume the character's
  // imported finger axes match X/Y/Z or that its wrists have zero twist.
  const across=delta(bones['finger5-1'+s],bones['finger2-1'+s])
  const down=delta(wrist,middle)
  const inward=across.clone().cross(down).normalize()
  if(inward.x*sign>0)inward.negate()
  const axis=down.clone().cross(inward).normalize()
  for(let digit=2;digit<=5;digit++){
    const base=bones['finger'+digit+'-1'+s],second=bones['finger'+digit+'-2'+s]
    const curl=(1-open)*(.53+digit*.083)
    aim(base,second,delta(base,second).lerp(down,.53*(1-open)).applyAxisAngle(axis,.26*curl))
    for(const [joint,factor] of [[second,.52],[bones['finger'+digit+'-3'+s],.25]]){
      rotate(joint,new T.Quaternion().setFromAxisAngle(axis,curl*factor).multiply(orient(joint)))
    }
  }
}
function captureVector(clips,gesture,k){
  const data=clips[gesture.capture]
  const frame=T.MathUtils.clamp(gesture.frame,0,data.length-1),lo=Math.floor(frame)
  return V().fromArray(data[lo],k).lerp(V().fromArray(data[Math.min(lo+1,data.length-1)],k),frame-lo)
}
// Fit the hair and colour grade once in the two adult models' bind space.
// The GLB files stay independent of the workbench's costume and lighting.
function wardrobe(source,scholar){
  if(scholar){
    const hair=source.scene.getObjectByName('TiedHair').geometry
    const p=hair.attributes.position
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
      const lift=ease((z-.062)/.05)*ease((1.51-y)/.1)*ease((y-1.31)/.07)*ease((.042-x)/.06)
      p.setXYZ(i,x-.007*lift,y+.0185*lift,z-.004*lift)
    }
    hair.computeVertexNormals()
  }
  const mats=new Set()
  source.scene.traverse(o=>{
    if(!o.isMesh||mats.has(o.material))return
    const m=o.material
    mats.add(m)
    if(m.name.endsWith('_TealMantle'))brocade(m,scholar)
    if(m.name.endsWith('_TiedHair'))m.alphaTest=.46
    if(m.name.endsWith('_Teeth'))m.color.multiplyScalar(.38)
    if(m.name.endsWith('_Iris'))m.roughness=.24
    if(m.name.endsWith('_Skin')){
      m.roughness=.63
      const p=o.geometry.attributes.position,rgb=[]
      for(let i=0;i<p.count;i++){
        const x=Math.abs(p.getX(i)),y=p.getY(i),z=p.getZ(i)
        const check=ease((z-.068)/.034)
        const cheek=check*Math.exp(-(((x-.045)/.021)**2+((y-(scholar?1.369:1.505))/.015)**2))
        const lip=check*Math.exp(-((x/.025)**4+((y-(scholar?1.35:1.481))/.007)**2))
        rgb.push(1+.062*cheek,1-.127*cheek-.22*lip,1-.071*cheek-.09*lip)
      }
      o.geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
      m.vertexColors=true
    }
  })
}
function createActor(source,slot,clips,look,garment){
  const body=new T.Group(),model=clone(source.scene)
  body.add(model)
  const bones={},shapes=[]
  model.traverse(o=>{
    if(o.isBone)bones[o.name]=o
    if(!o.isMesh)return
    if(o.morphTargetDictionary)shapes.push(o)
    o.frustumCulled=false
    o.castShadow=!/Hair|Brows/.test(o.name)
    if(slot>0&&/Wool|Brocade|Mantle|Woven/.test(o.material.name)){
      const source=o.material
      o.material=source.clone()
      o.material.onBeforeCompile=source.onBeforeCompile
      o.material.customProgramCacheKey=source.customProgramCacheKey
      o.material.color.multiply(new T.Color([0xffdfbb,0xe08d76,0x8ee5fa,0xcc9dff][slot%4]))
    }
  })
  const rest=Object.values(bones).map(o=>[o,o.quaternion.clone()])
  const pelvis=bones.root,home=pelvis.position.clone()
  const scale=1.1
  body.scale.setScalar(scale)
  body.updateMatrixWorld(true)
  const ground=new T.Box3().setFromObject(model,true).min.y
  const eyeHeight=world(bones.eyeL).y-ground
  const limbs=['L','R'].map((s,j)=>{
    const thigh=bones['upperleg01'+s],calf=bones['lowerleg01'+s],foot=bones['foot'+s]
    const hip=world(thigh),knee=world(calf),ankle=world(foot)
    const sign=j?-1:1
    return {s,j,sign,thigh,calf,foot,hip,ankle,flat:orient(foot),
      a:hip.distanceTo(knee),b:knee.distanceTo(ankle),
      arm:bones['upperarm01'+s],elbow:bones['lowerarm01'+s],wrist:bones['wrist'+s],middle:bones['finger3-1'+s]}
  })
  const animate=bindKinetics({body,bones,clips,limbs,ground,garment})
  const pose=(take,frame,i,pos,other,height,beat,dt,duration)=>{
    // Work in actor space with metre lengths. Undo only the world placement, then
    // rebuild from the bind pose so evaluating this frame never depends on history.
    body.position.set(0,0,0);body.quaternion.identity()
    for(const [b,q] of rest)b.quaternion.copy(q)
    pelvis.position.copy(home)
    const t=frame/take.fps,id=take.cast[i].id,live=beat.actor===id
    const p=performanceAt(take,frame,id),phase=i*2.75
    const localTurn=Math.atan2(other.x-pos.x,other.z-pos.z)-pos.yaw
    const targetYaw=pos.look?.yaw??Math.atan2(Math.sin(localTurn),Math.cos(localTurn))
    const distance=pos.look?.distance??Math.hypot(other.x-pos.x,other.z-pos.z)
    const targetPitch=Math.atan2(eyeHeight+(pos.air||0)-height,distance-.16)
    const battle=pos.kinetics?.fantasy
    const step=pos.step,walk=step&&!battle?Math.sin(Math.PI*step.phase):0
    const shift=step?Math.sin(4*Math.PI*step.phase)*walk:0
    const swing=step?Math.sin((step.phase-.22)*Math.PI*2)*walk*step.forward:0
    const strideLean=walk*.068*(step?.forward||0)
    const engage=!pos.kinetics&&live&&beat.action==='skill'
    const defend=!pos.kinetics&&(live&&beat.action==='guard'||!live&&beat.target===id&&beat.action==='skill')
    const extension=engage?ease((dt-.13)/.42)*ease((Math.min(duration,1.46)-dt)/.56):0
    const block=defend?ease((dt-(live?0:.32))/.32)*ease((duration-dt)/.34):0
    const recoil=block*ease((dt-.7)/.15)*ease((1.25-dt)/.4)
    const ready=engage?ease(dt/.21)*ease((.67-dt)/.38):0
    // Bias weight from foot to foot, keeping each supporting ankle fixed.
    const move=V(.015*Math.sin(t*1.33+phase)-shift*.036,0,.007*p.breath)
    for(const leg of limbs){
      const toe=leg.target=leg.ankle.clone()
      toe.x-=leg.sign*.042
      toe.z+=leg.sign*(i%2?1:-1)*.037
      if(step){
        const u=step.swing[leg.j]
        if(!pos.kinetics&&u.yaw)toe.applyAxisAngle(Y,u.yaw)
        toe.add(V(u.x,u.y,u.z).applyAxisAngle(Y,-pos.yaw))
      }
      // Battle plants and airborne feet are solved together after the
      // pelvis is posed. Do not compress the walk pose a second time.
      if(battle)continue
      const reach=leg.a+leg.b-.0008
      const dx=toe.x-leg.hip.x-move.x,dz=toe.z-leg.hip.z-move.z
      move.y=Math.min(move.y,toe.y+Math.sqrt(Math.max(0,reach**2-dx**2-dz**2))-leg.hip.y)
    }
    move.y-=.0006*(1-p.breath)+walk*.007+block*.038+ready*.024
    pelvis.position.copy(pelvis.parent.worldToLocal(world(pelvis).add(move)))
    if(!battle)for(const {thigh,calf,foot,a,b,target,sign,flat,j} of limbs){
      const hip=world(thigh),axis=target.clone().sub(hip),d=axis.length()
      axis.normalize()
      const pole=V(.095*sign,0,1)
      pole.addScaledVector(axis,-pole.dot(axis)).normalize()
      const along=(a*a-b*b+d*d)/(2*d)
      const h=Math.sqrt(Math.max(0,a*a-along*along))
      aim(thigh,calf,pole.multiplyScalar(h).addScaledVector(axis,along))
      aim(calf,foot,target.clone().sub(world(calf)))
      const yaw=!pos.kinetics&&step?.swing[j].yaw
      rotate(foot,yaw?new T.Quaternion().setFromAxisAngle(Y,yaw).multiply(flat):flat)
    }
    const lean=p.lean+strideLean+extension*.13-.095*recoil
    const turn=p.turn+(pos.look?.turn||0)+.096*swing+.16*extension-.18*ready
    const sway=-.026*Math.sin(t*1.33+phase)+.03*shift
    tilt(bones.spine03,lean*.42,turn*.48,sway)
    tilt(bones.spine01,lean*.58,turn*.52,-sway*.37)
    // Head follows the scene partner. Eyes lead the head on a glance.
    const gaze=pos.look?targetYaw:Math.min(.94,Math.max(-.94,targetYaw))
    const dx=gaze*.79+p.yaw-turn,dy=targetPitch*.74+p.pitch-lean
    tilt(bones.neck01,dy*.38,dx*.42,p.roll*.4)
    tilt(bones.head,dy*.62,dx*.58,p.roll*.6)
    for(const eye of [bones.eyeL,bones.eyeR])tilt(eye,targetPitch*.26+p.eyesY,gaze*.21+p.eyesX,0)
    if(!battle)for(const {arm,elbow,wrist,middle,sign,j,s} of limbs){
      const off=sign*Math.sin(t*1.94+phase)*.024
      const up=V(sign*.238,-1,-.085+off+sign*.19*swing)
      const fore=V(sign*.104,-.96,.295+off+sign*.21*swing)
      const g=p.gesture
      if(g){
        const weight=Math.min(.92,g.weight*(sign===g.hand?1.17:.33))
        const upper=captureVector(clips,g,j*9)
        const lower=captureVector(clips,g,j*9+3)
        upper.x=sign*Math.max(.21,sign*upper.x)
        up.lerp(upper,weight)
        fore.lerp(lower,weight)
      }
      if(block){
        up.lerp(V(sign*.27,-.78,.49),block)
        fore.lerp(V(-sign*.44,.76,.38),block)
      }
      if(engage){
        if(j===1){
          up.lerp(V(-.42,-.88,-.28),ready).lerp(V(-.08,.04,1),extension)
          fore.lerp(V(.52,.35,.77),ready).lerp(V(.08,.28,1),extension)
        }else{
          up.lerp(V(.68,-.64,-.37),extension)
          fore.lerp(V(.27,-.68,.69),extension)
        }
      }
      // Keep hanging hands outside the flared hem. A lifted hand may cross
      // the centreline only once it has cleared the front of the garment.
      const safe=ease((.85-fore.z)/.38)
      fore.x+=(sign*Math.max(.104,sign*fore.x)-fore.x)*safe
      up.applyAxisAngle(X,lean).applyAxisAngle(Y,turn)
      fore.applyAxisAngle(X,lean).applyAxisAngle(Y,turn)
      aim(arm,elbow,up)
      aim(elbow,wrist,fore)
      // Keep the hand close to the forearm line; avoid broken wrists on contact.
      aim(wrist,middle,fore.clone().add(V(-.07*sign,-.067,.015)))
      restHand(bones,s,sign,wrist,middle,Math.min(1,extension+block*.78+(g?.weight||0)*.6))
    }
    if(battle){
      const {kind,t,accent,duration}=pos.kinetics
      const effort=kind==='cast'?ease(1-Math.abs(t-accent)/.24):0
      const shock=kind==='impact'?ease(t/.08)*ease((.55-t)/.44)*ease((duration-t)/.24):0
      p.smile=0
      p.jaw=Math.max(p.jaw,.48*effort,.58*shock)
      p.blink=Math.max(p.blink,.13+.59*shock+.12*effort,.73*pos.down)
      p.brow=Math.min(1,p.brow+.32*shock)
    }
    const weights=look?faceWeights(p,beat,frame,take.fps,live,look):
      {Fcl_MTH_A:p.jaw*.32,Fcl_EYE_Close:p.blink,Fcl_MTH_Joy:p.smile,Fcl_BRW_Surprised:p.brow}
    for(const o of shapes){
      for(const [k,v] of Object.entries(weights)){
        const n=o.morphTargetDictionary[k]
        if(n!==undefined)o.morphTargetInfluences[n]=v
      }
    }
    if(pos.kinetics)animate(pos.kinetics,{step:pos.step,yaw:pos.yaw,gaze:targetYaw,pitch:targetPitch,time:t})
    body.position.set(pos.x,-ground,pos.z)
    body.rotation.y=pos.yaw
    body.updateMatrixWorld(true)
  }
  return {body,pose,eyeHeight,bones}
}

export async function ensemble(scene,glow,hero=false){
  const loader=new GLTFLoader()
  const [scholar,pilot,{clips}]=await Promise.all([
    ...['HarborScholar','HarborPilot'].map(key=>loader.loadAsync('/app/humans/'+key+'.glb')),
    fetch('/app/humans/conversation.json').then(r=>r.json())])
  wardrobe(scholar,true);wardrobe(pilot,false)
  for(const source of [scholar,pilot])bindSoles(source.scene)
  const sources=hero?{
    harborWoman:harborVariant(scholar,true),harborMan:harborVariant(pilot,false),
    azurite:scholar,cinnabar:pilot
  }:{scholar,pilot}
  if(hero)await Promise.all([dressHero(scholar,true),dressHero(pilot,false)])
  const costume=hero?bindFantasy(sources):null
  // Both variants of a rig wear the fitted boots during the battle, even
  // when the first evaluation after a seek starts in a kneeling pose.
  const scholarSuit=hero&&sources.azurite.scene.getObjectByName('Azurite')
  const pilotSuit=hero&&sources.cinnabar.scene.getObjectByName('Cinnabar')
  const pool=Object.fromEntries(Object.keys(sources).map(key=>[key,[]]))
  function actor(kind,slot){
    if(pool[kind][slot])return pool[kind][slot]
    const suit=kind==='harborWoman'||kind==='azurite'?scholarSuit:pilotSuit
    const person=createActor(sources[kind],slot,clips,hero?kind:null,suit)
    person.look=kind
    const mat=new T.MeshBasicMaterial({map:glow,transparent:true,color:0x020305,opacity:.86,depthWrite:false})
    person.shadow=new T.Mesh(new T.PlaneGeometry(1.34,1.11),mat)
    person.shadow.rotation.x=-Math.PI/2
    scene.add(person.body,person.shadow)
    return pool[kind][slot]=person
  }
  return function place(take,frame,spread,c,dt,duration){
    for(const people of Object.values(pool))for(const p of people)p.body.visible=p.shadow.visible=false
    if(!take)return
    const counts=Object.fromEntries(Object.keys(pool).map(key=>[key,0]))
    const people=castLooks(take.cast,hero).map(key=>actor(key,counts[key]++))
    const poses=take.preview==='hero'?choreograph(take,frame,spread).poses:blockingAt(take,frame,spread)
    return people.map((p,i)=>{
      const pos=poses[i],other=poses[pos.partner]||poses[0]
      p.body.visible=p.shadow.visible=true
      p.shadow.position.set(pos.x,.006,pos.z)
      p.shadow.material.opacity=.86/(1+2.2*(pos.air||0))
      const height=pos.look?.weights.reduce((h,w,j)=>h+w*(people[j].eyeHeight+(poses[j].air||0)-.69*(poses[j].down||0)),0)??(people[pos.partner]?.eyeHeight||p.eyeHeight)
      p.pose(take,frame,i,pos,other,height,c,dt,duration)
      costume?.(p,take,frame,i,pos)
      return {person:p,at:V(pos.x,0,pos.z),face:world(p.bones.eyeL).lerp(world(p.bones.eyeR),.5)}
    })
  }
}
