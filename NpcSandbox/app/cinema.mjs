import * as T from 'three'
import {ensemble} from './ensemble.mjs'
import {sanctum} from './sanctum.mjs'
import {sorcery} from './sorcery.mjs'
import {choreograph} from '../sdk/director.mjs'
import {smallGroup} from '../sdk/group.mjs'
import {fightLens} from './battle-camera.mjs'
import {wardLights} from './ward.mjs'
const V=(...v)=>new T.Vector3(...v)
const clamp=x=>Math.min(1,Math.max(0,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
const at=(actor,key)=>actor.person.bones[key].getWorldPosition(V())
const phase=(x,a,b)=>clamp((x-a)/Math.max(.01,b-a))

// Fit every mark of the entire walk to the same camera. A review from
// either side must not pan or zoom when a performer takes a step.
const marksByTake=new WeakMap()
function marks(take,spread){
  const saved=marksByTake.get(take)
  if(saved?.spread===spread)return saved.marks
  const frames=[0,...take.cues.filter(c=>['approach','retreat'].includes(c.action)).map(c=>c.frame+c.frames)]
  const marks=frames.flatMap(f=>choreograph(take,f,spread).poses)
  marksByTake.set(take,{spread,marks})
  return marks
}

function clearSight(people,index,ray,distance,margin=.55){
  return people.every((p,j)=>{
    if(j===index)return true
    const offset=p.at.clone().sub(people[index].at)
    const along=Math.min(distance,Math.max(0,offset.dot(ray)))
    return offset.addScaledVector(ray,-along).length()>margin
  })
}

// The line of action fixes screen direction. Try same-side angles and a
// shorter lens position before accepting a foreground shoulder in the shot.
function single(people,index,other,u,aspect,reaction){
  const subject=people[index],at=subject.at,eye=subject.person.eyeHeight
  const axis=people[other].at.clone().sub(at).normalize()
  const side=axis.x<0?-1:1
  const normal=V(-axis.z,0,axis.x).multiplyScalar(side)
  const scale=reaction?.92:1
  let camera
  for(const radius of [1.68,1.45,1.23,1.02]){
    for(const angle of [.59,.72,.84,.97,.48,1.12]){
      const ray=axis.clone().multiplyScalar(Math.cos(angle)).addScaledVector(normal,Math.sin(angle))
      const distance=radius*scale
      if(!clearSight(people,index,ray,distance))continue
      camera={ray,distance}
      break
    }
    if(camera)break
  }
  const {ray,distance}=camera??{ray:normal,distance:1.1}
  const position=at.clone().addScaledVector(ray,distance*(1-.068*ease(u)))
  position.y=eye+.026
  const focus=at.clone().setY(eye).lerp(subject.face,.36)
  focus.y-=.082*scale
  focus.addScaledVector(V(ray.z,0,-ray.x),side*.122*Math.min(1,aspect)*scale)
  return {position,focus,fov:2*Math.atan(.397*scale/distance)*180/Math.PI,mode:'portrait',indices:[index]}
}

// Turn a two-shot across the pair's line, not square to the stage. Both
// faces then read in profile, even if one is standing further upstage.
function pair(people,a,b,u,aspect,full){
  const p=people[a],q=people[b],fov=30,half=Math.tan(fov*Math.PI/360)
  const focus=p.at.clone().lerp(q.at,.5)
  focus.y=full?1.02:(p.person.eyeHeight+q.person.eyeHeight)/2-.21
  const axis=q.at.clone().sub(p.at).normalize()
  const normal=V(-axis.z,0,axis.x).multiplyScalar(axis.x<0?-1:1)
  const front=V(0,0,1)
  let position
  for(const k of full?[1]:[0,.32,.67,1]){
    const ray=normal.clone().lerp(front,k).normalize()
    const right=V(ray.z,0,-ray.x)
    const r=Math.max(...[p,q].map(s=>{
      const offset=s.at.clone().sub(focus)
      const width=Math.abs(offset.dot(right))+(full?.67:.47)
      return offset.dot(ray)+Math.max(full?1.24:.69,width/aspect)/half
    }))
    const base=focus.clone().setY(0).addScaledVector(ray,r+.14)
    position=base.clone().addScaledVector(ray,-.14*ease(u)).setY(1.46)
    if([a,b].every(j=>{
      const line=base.clone().sub(people[j].at),length=line.length()
      return clearSight(people,j,line.normalize(),length,.5)
    }))break
  }
  return {position,focus,fov,mode:'action',indices:[a,b]}
}

function replyCut(take,i){
  const cue=take.cues[i],next=take.cues[i+1]
  return cue?.action==='speak'&&(!cue.camera||cue.camera==='auto')&&
    cue.frames/take.fps>=(i===0?3.8:2.24)&&/[?？]/.test(cue.text)&&
    next?.actor===cue.target&&next.target===cue.actor&&next.action==='speak'&&
    (!next.camera||next.camera==='auto')
}

// A listener who turns to someone else can carry the close-up across the
// edit. Use the same arc and clock on both sides of the dialogue boundary.
function holdReaction(take,i,people,seconds,aspect){
  const line=take.cues[i],next=take.cues[i+1]
  if(line?.reaction!=='stunned'||line.action!=='speak'||line.frames/take.fps<(i===0?3.8:2.24)||
    next?.actor!==line.target||next.target===line.actor||next.action!=='speak'||
    [line,next].some(c=>c.camera&&c.camera!=='auto'))return
  const id=x=>take.cast.findIndex(p=>p.id===x)
  const actor=id(line.target),origin=people[actor].at
  const first=single(people,actor,id(line.actor),0,aspect,true)
  const last=single(people,actor,id(next.target),1,aspect,false)
  const path=u=>{
    const eye=first.position.clone().lerp(last.position,u)
    const ray=eye.clone().sub(origin).setY(0).normalize()
    const distance=1.55-.09*u
    return {position:origin.clone().addScaledVector(ray,distance).setY(eye.y),ray,distance}
  }
  // Reject the entire move if a foreground actor would cross the sightline.
  for(let j=0;j<=8;j++){
    const {ray,distance}=path(.16+.68*j/8)
    if(!clearSight(people,actor,ray,distance,.63))return
  }
  const u=.16+.68*ease(phase(seconds,-1,1.56))
  return {...first,position:path(u).position,focus:first.focus.lerp(last.focus,u)}
}

// Export the shot separately from WebGL so hosts can inspect framing and
// verify the cut and the response are attached to the same work frame.
export function groupShot(take,beat,people,view,spread,aspect){
  const {a,b,i,t,duration,cue,info}=beat
  const automatic=!cue.camera||cue.camera==='auto'
  const wide=view!=='auto'||cue.camera==='wide'
  const start=i===0?Math.min(1.5,duration*.55):0
  const establish=automatic&&i===0&&(duration<2.18||t<start)
  const u=clamp(t/duration)
  const fov=30,half=Math.tan(fov*Math.PI/360)
  if(wide||establish){
    const sign=view==='reverse'?-1:1
    const list=marks(take,spread)
    const r=Math.max(...list.map(p=>sign*p.z+Math.max(1.24,(Math.abs(p.x)+.51)/aspect)/half))
    const entry=!wide?1-ease(t/start):0
    return {position:V(0,1.34+.47*entry,sign*(r+.43*entry)),focus:V(0,1.02,0),
      fov,mode:'action',indices:people.map((_,j)=>j)}
  }
  const talk=info.kind==='talk'||info.kind==='ready'
  const last=i===take.cues.length-1
  const prev=take.cues[i-1]
  const exchange=prev?.actor===cue.target
  const walking=['approach','retreat'].includes(cue.action)
  const held=holdReaction(take,i-1,people,t,aspect)||
    (t>=duration-1&&holdReaction(take,i,people,t-duration,aspect))
  if(held)return held
  // Begin a reverse on the question's tail and hold through the reply.
  // Never restart the push-in just because the audio has changed hands.
  const lead=.27
  const reply=replyCut(take,i)
  if(reply&&t>=duration-lead)return single(people,b,a,phase(t,duration-lead,duration+take.cues[i+1].frames/take.fps),aspect,true)
  const answer=cue.reaction==='stunned'||last&&!/[?？]/.test(cue.text)
  const reaction=automatic&&talk&&answer&&duration>=(i===0?3.8:2.24)&&t>=duration-1
  if(reaction)return single(people,b,a,phase(t,duration-1,duration),aspect,true)
  if(replyCut(take,i-1))return single(people,a,b,phase(t,-lead,duration),aspect,true)
  // A new addressee may be on the opposite side of the speaker. Hold
  // the outgoing view through the turn so the close-up opens on a face.
  if(automatic&&talk&&prev&&!exchange&&t<Math.min(.56,duration*.36)){
    const old=prev.actor===cue.actor?prev.target:prev.actor
    const then=people[take.cast.findIndex(p=>p.id===old)].at.clone().sub(people[a].at)
    const now=people[b].at.clone().sub(people[a].at)
    const angle=then.angleTo(now)
    const hold=prev.target===cue.actor?(cue.leadFrames||0)/take.fps:0
    if(t<Math.max(hold,angle>1.24?.23+.13*angle:0)){
      const before=choreograph(take,prev.frame+prev.frames-1,spread)
      return groupShot(take,before,people,view,spread,aspect)
    }
  }
  const paired=automatic&&talk&&!exchange&&i>0&&!last&&
    (duration<2.35||prev?.target!==cue.actor)
  if(cue.camera==='close'||automatic&&(talk&&!paired||walking&&cue.text&&duration>2.08&&t>=1.12)){
    const cut=walking?1.12:start
    return single(people,a,b,phase(t,cut,duration),aspect,false)
  }
  return pair(people,a,b,u,aspect,walking||!talk)
}

// Share the workbench clock. The camera operator reads an action, partner and
// event times, never dialogue fragments, story names or hand-picked frame lists.
export async function cinema(renderer,shoot){
  const scene=new T.Scene()
  const set=sanctum(scene)
  const [place]=await Promise.all([ensemble(scene,set.glow,true),set.ready])
  const cam=new T.PerspectiveCamera(32,16/9,.038,165)
  scene.add(cam)
  const fx=sorcery(scene,set.glow)
  const wards=wardLights(scene,set.glow)
  const rim=new T.DirectionalLight(0xffd3a0,1.2)
  rim.position.set(-2,2.1,1.8)
  scene.add(rim)
  // At launch the projectile separates from the live hand. Re-evaluate that
  // exact pose after a seek as well, with a cache per take and spread.
  const origins=new WeakMap()
  function draw(take,frame,view,spread){
    const beat=choreograph(take,frame,spread)
    const {info,cue,i,a,b,t,duration,poses}=beat
    const {kind,release,arrival,result,side}=info
    const cast=kind==='cast',drive=kind==='drive',guard=kind==='brace'
    const talk=kind==='talk'||kind==='ready'
    const active=frame>=cue.frame&&frame<cue.frame+cue.frames
    const handId=side>0?'wristL':'wristR'
    const burst=['cast','drive','impact','brace','charge','evade'].includes(kind)
    const showFX=view==='auto'&&burst&&active&&(!smallGroup(take)||!!poses[a].kinetics)
    const fantasy=take.genre==='fantasy'
    const palm=(actor,s)=>at(actor,s>0?'wristL':'wristR').lerp(at(actor,s>0?'finger3-1L':'finger3-1R'),.75)
    let origin,contact
    if(showFX&&cast){
      const f=cue.frame+Math.min(cue.frames-1,Math.round(release*take.fps))
      if(!origins.has(take))origins.set(take,new Map())
      const map=origins.get(take),key=i+'/'+spread
      if(!map.has(key)){
        const snap=place(take,f,spread,cue,(f-cue.frame)/take.fps,duration)
        const start=fantasy?palm(snap[a],side):at(snap[a],handId)
        if(fantasy){
          const moment=result==='miss'?Math.max(0,arrival-.47):arrival
          const k=cue.frame+Math.min(cue.frames-1,Math.round(moment*take.fps))
          const actors=place(take,k,spread,cue,(k-cue.frame)/take.fps,duration)
          const q=actors[b],toward=actors[a].at.clone().sub(q.at).normalize()
          const spot=result==='block'?palm(q,1).lerp(palm(q,-1),.5).addScaledVector(toward,.16):
            q.face.clone().lerp(q.at,.215).addScaledVector(toward,result==='miss'?-.3:.09)
          map.set(key,{start,spot})
        }else map.set(key,{start})
      }
      origin=map.get(key).start.clone()
      contact=map.get(key).spot
    }
    const people=place(take,frame,spread,cue,t,duration)
    wards(take,frame,people,fantasy&&view==='auto')
    const subject=people[a],target=people[b]
    const from=subject.at,to=target.at
    const line=to.clone().sub(from),d=line.length()
    line.normalize()
    const forward=V(line.z,0,-line.x).multiplyScalar(line.x>0?-1:1)
    const mid=from.clone().lerp(to,.5)
    const hand=fantasy?palm(subject,side):at(subject,handId)
    const mark=to.clone().setY(target.person.eyeHeight-.28).addScaledVector(line,-.17)
    if(result==='miss'){
      mark.y+=.53
      mark.addScaledVector(forward,.48*side)
    }
    if(result==='block')mark.addScaledVector(line,-.34)
    if(!cast&&!drive)mark.copy(from).setY(subject.person.eyeHeight-.27)
    if(contact)mark.copy(contact)
    const key=take.library?.find(s=>s.id===cue.skill)?.color
    const color=/^#[a-fA-F\d]{6}$/.test(key||'')?parseInt(key.slice(1),16):a%2?0xff823c:0x66f2ff
    fx(showFX?{kind,release,arrival,seed:307+i*79,origin:origin??hand,hand,to:mark,color:fantasy&&!key?undefined:color,from,stepping:!!poses[a].step,
      genre:take.genre,skill:cue.skill,result,strength:info.strength,air:poses[a].air,customColor:!!key,
      landing:[{at:subject.at,step:poses[a].step},{at:target.at,step:poses[b].step}],
      hit:result==='hit'||result==='block',duration,elapsed:t,time:frame/take.fps}:null)
    set.setWeather?.(take.weather,fantasy)
    rim.color.set(fantasy?0xffb96b:0xffd3a0)
    rim.intensity=fantasy?1.63:1.2
    set.update(frame/take.fps)
    cam.aspect=renderer.domElement.width/renderer.domElement.height
    const u=clamp(t/duration)
    const focus=V()
    let close=false,roll=0
    const shot=(p,q,fov,angle=0)=>{
      cam.position.copy(p)
      focus.copy(q)
      cam.fov=fov
      roll=angle
    }
    const track=(pos,across,height,dist)=>pos.clone().addScaledVector(line,across).addScaledVector(forward,dist).setY(height)
    function portrait(p,dir,amount,scale=1){
      close=true
      const eye=p.person.eyeHeight
      const mark=p.at.clone().setY(eye)
      // Camera operator follows only a small part of the head's movement.
      const face=mark.lerp(p.face,.43).addScaledVector(line,.088*dir)
      face.y-=.034
      const ray=track(p.at,dir*(1.21-.21*amount)*scale,eye+.012*dir-.046*amount,(.72+.13*amount)*scale)
      shot(ray,face,24)
    }
    if(fantasy){
      const s=fightLens(take,beat,people,view,cam.aspect,hand,mark,origin)
      close=s.close
      shot(s.position,s.focus,s.fov,s.roll)
    }else if(smallGroup(take)){
      const frame=groupShot(take,beat,people,view,spread,cam.aspect)
      close=frame.mode==='portrait'
      shot(frame.position,frame.focus,frame.fov)
    }else if(view!=='auto'||cue.camera==='wide'){
      let r=4.5
      for(const p of people)r=Math.max(r,(Math.abs(p.at.x)+.76)*2.14+Math.abs(p.at.z))
      const z=view==='reverse'?-r:r
      shot(V(0,1.17,z),V(0,.96,0),29)
    }else if(cue.camera==='close'){
      portrait(subject,1,u)
    }else if(cue.camera==='pair'){
      shot(track(mid,-.24,1.25,Math.max(3.9,(d+1.5)*1.13)),mid.clone().setY(1.13),30)
    }else if(cast){
      // A low close shot through the preparation, then a cut *before* release
      // with enough time to see the burst travel across the established axis.
      const cut=Math.max(.06,release-.135)
      if(t<cut){
        const p=ease(t/cut)
        const chest=from.clone().lerp(subject.face,.79).addScaledVector(line,.12)
        const framed=chest.lerp(hand,.19)
        shot(track(from,1.57-.43*p,1.08-.41*p,1.31+.21*p),framed,34,-.043-.053*p)
      }else if(t<=arrival+.25||duration-arrival<.65){
        const p=ease(phase(t,cut,arrival+.5))
        const r=Math.max(3.67,(d+1.48)*1.1)
        shot(track(mid,-.58+.95*p,.83+.35*p,r+.76*(1-p)),mid.clone().setY(1.08),31,-.076+.128*p)
        if(result==='hit'||result==='block'){
          const pulse=Math.exp(-10*Math.max(0,t-arrival))*Number(t>=arrival)
          cam.position.addScaledVector(forward,.13*pulse)
          roll+=.028*pulse*Math.sin(53*t)
        }
      }else{
        const p=phase(t,arrival+.25,duration)
        const shoulder=target.face.clone().lerp(to,.14)
        shot(track(to,-1.67-.23*p,1.24+.13*p,1.22),shoulder,32,.063*(1-p))
      }
    }else if(drive&&cue.text&&duration>1.85&&t>=1.02){
      portrait(subject,1,phase(t,1.02,duration),1.21)
    }else if(drive||guard||kind==='evade'||kind==='impact'){
      const path=ease(u)
      const start=drive?-.61:.42
      const pos=track(from,start+path*.82,.29+.63*path,3.23+.29*path)
      shot(pos,track(from,.24,1.02+.16*path,0),36,-.064+.09*path)
    }else if(i===0&&t<Math.min(1.36,duration*.57)){
      const entry=ease(t/Math.min(1.36,duration*.57))
      const dist=(d+1.43)*1.46
      shot(track(mid,-1.42+.97*entry,1.35+.82*entry,dist+1.41*(1-entry)),mid.clone().setY(1.02),32)
    }else if(i===take.cues.length-1&&duration>=2&&t>=duration-1.15){
      portrait(target,-1,phase(t,duration-1.15,duration),.81)
    }else if(talk){
      portrait(subject,1,u,i===take.cues.length-1?.95:1.04)
    }else{
      shot(track(from,.93,.91,2.26),subject.face.clone().lerp(from,.19),29,.022)
    }
    cam.up.set(0,1,0)
    cam.lookAt(focus);cam.rotateZ(roll)
    cam.updateProjectionMatrix()
    if(view==='auto')shoot(scene,cam,close?'portrait':'action',cam.position.distanceTo(focus))
    else renderer.render(scene,cam)
    return i
  }
  return draw
}
