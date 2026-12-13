import * as sdk from './play-runtime.js'
import {createPanel} from './interaction-panel.js'

const $=s=>document.querySelector(s)
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const toward=(a,b)=>Math.atan2(b.x-a.x,b.z-a.z)
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const direction=yaw=>({x:Math.sin(yaw),z:Math.cos(yaw)})
const set=(s,text)=>{const el=$(s);if(el.textContent!==text)el.textContent=text}
const fixed=1/60

// In-world markers share the depth buffer with the map. Only the name is a HUD element.
function visuals(T,scene){
  const group=new T.Group(),pool=[],bursts=[]
  scene.add(group)
  const orb=new T.IcosahedronGeometry(1,1)
  function mesh(shape,color,opacity=1){
    const m=new T.Mesh(shape,new T.MeshBasicMaterial({color,opacity,transparent:true,depthWrite:false,side:T.DoubleSide,toneMapped:false}))
    group.add(m)
    return m
  }
  const ring=mesh(new T.RingGeometry(.49,.515,64),0xffda91,.85)
  const focus=mesh(new T.RingGeometry(.56,.63,56,1,0,Math.PI*.33),0xffefd1,.9)
  const arc=mesh(new T.RingGeometry(.92,1,56,1,0,Math.PI*.8),0xffefbc,.8)
  const glow=new T.PointLight(0xffd593,0,3)
  group.add(glow)
  const fill=new T.HemisphereLight(0xfff6eb,0xffdcc6,.65)
  group.add(fill)
  ring.rotation.x=focus.rotation.x=arc.rotation.x=-Math.PI/2
  function dot(index,position,radius,color,alpha){
    const m=pool[index]??=mesh(orb,color)
    m.position.copy(position)
    m.scale.setScalar(radius)
    m.material.color.set(color)
    m.material.opacity=alpha
    m.visible=true
  }
  return {
    impact(hit){bursts.push({hit,life:0})},
    reset(){bursts.length=0},
    draw(dt,hero,guest,locked,state,spell){
      ring.position.copy(guest.position);ring.position.y+=.045
      focus.visible=locked;focus.position.copy(ring.position);focus.rotation.z+=dt*2
      const swing=state.elapsed-(spell?.release??0)
      arc.visible=!!spell&&spell.pattern==='sweep'&&swing>-.13&&swing<.25
      if(arc.visible){
        arc.position.copy(hero.position);arc.position.y+=.86
        arc.rotation.z=hero.rotation.y-Math.PI*.9+swing*2.5
        arc.scale.setScalar(spell.reach*(.88+swing*.65))
        arc.material.color.set(spell.color)
        arc.material.opacity=.9*(.25-swing)/.38
      }
      let i=0
      for(const s of state.shots){
        if(i>160)break
        dot(i++,s,clamp(s.radius*.55,.035,.19),s.color,s.tail?.3:.96)
        const trail=Array.isArray(s.trail)?s.trail:[]
        for(let j=0;j<trail.length;j+=Math.max(1,Math.ceil(trail.length/12))){
          const p=trail[j]?.pos??trail[j]
          if(Number.isFinite(p?.x))dot(i++,p,.04,s.color,.48)
        }
      }
      glow.intensity=0
      for(let b=bursts.length-1;b>=0;b--){
        const item=bursts[b],hit=item.hit,t=item.life+=dt
        if(t>.52){bursts.splice(b,1);continue}
        glow.position.copy(hit);glow.color.set(hit.color);glow.intensity=7*Math.exp(-t*10)
        for(let j=1;j<=22;j++){
          const d=t*(1+2*(j%5)/5),a=j*2.4
          dot(i++,{x:hit.x+Math.sin(a)*d,y:hit.y+(j%7-1)*t*.8-4*t*t,z:hit.z+Math.cos(a)*d},
            .045*(1-t/.55),j%2?hit.color:0xfff2c7,1-t/.55)
        }
      }
      for(;i<pool.length;i++)pool[i].visible=false
    },
    dispose(){
      scene.remove(group)
      for(const m of group.children){m.material?.dispose();if(m.geometry!==orb)m.geometry?.dispose()}
      orb.dispose()
    }
  }
}

// The voice in the take is signed 16-bit, little-endian, mono 24 kHz. Decode only on request.
function voice(){
  let ctx,node
  const stop=()=>{node?.stop();node=null}
  return {
    speak(cue){
      stop()
      if(!cue?.pcm||!window.AudioContext)return
      ctx??=new AudioContext()
      ctx.resume().catch(()=>{})
      const bytes=Uint8Array.from(atob(cue.pcm),ch=>ch.charCodeAt(0))
      const data=new DataView(bytes.buffer),buffer=ctx.createBuffer(1,bytes.length/2,24000)
      const wave=buffer.getChannelData(0)
      for(let i=0;i<wave.length;i++)wave[i]=data.getInt16(2*i,true)/32768
      node=ctx.createBufferSource()
      node.buffer=buffer
      node.connect(ctx.destination)
      node.start()
    },
    stop,
    close(){stop();ctx?.close()}
  }
}

export async function start(stage,project,leave,fallback,saveEnvironment){
  const {THREE:T,scene,camera}=stage,{npc,skill,physics}=project.modules
  const performance=JSON.parse(new TextDecoder().decode(npc))
  const lines=performance.cues.filter(c=>c.text?.trim())
  const materials={grass:'草地',wood:'木板',water:'水中',stone:'石地',snow:'积雪',sand:'沙地',ice:'冰面',mud:'泥地',soil:'土路'}
  let accepted=sdk.interactionSettings(project.environment?JSON.parse(new TextDecoder().decode(project.environment)):
    {speed:clamp((stage.wind??.6)*5,0,20)})
  let habitat,panel,editing=false,jump=false,env,changed=false
  const sim=await sdk.createPlayRuntime({skill,physics,npc,timeline:project.timeline,
    canHit(from,to){
      const end=stage.sight(from.x,from.z,to.x-from.x,to.z-from.z,stage.ground(from.x,from.z))
      return distance(end,to)<.015
    },
    canMove(from,to){
      if(!stage.walkable(to.x,to.z,from.y))return false
      return {...to,y:stage.ground(to.x,to.z,from.y)}
    }
  })
  let models,fx,request
  const audio=voice(),keys=new Set(),controller=new AbortController()
  const ui=$('#game'),tag=$('#tag'),speech=$('#speech'),result=$('#result')
  const on=(element,event,fn)=>element.addEventListener(event,fn,{signal:controller.signal})
  const spells=sim.skills.slice(0,9)
  let player,target,hero,guest,yaw,pitch,zoom,locked,drag,command,contact,motion
  let time,state,hits,cue,talkUntil,returnAt,finishAt,castSeen,noticeUntil,travel,swapped=false
  let last=0,acc=0,paused=false
  let chain=null
  const pin=new T.Vector3(),aim=new T.Vector3()
  const actorName=id=>sim.cast.find(a=>a.id===id)?.name||'同伴'
  const show=(text,seconds=1.6)=>{
    set('#outcome',text);noticeUntil=time+seconds
  }
  const bind=(sel,fn)=>on($(sel),'click',()=>{fn();ui.focus({preventScroll:true})})
  function reset(){
    sim.reset();fx.reset();audio.stop();keys.clear();drag=command=chain=null
    speech.hidden=result.hidden=true
    time=hits=cue=contact=motion=travel=talkUntil=noticeUntil=finishAt=returnAt=0
    state={castId:null,shots:[]};castSeen=false
    const spawn=habitat.config.spawn
    const custom=spawn?.worldId===stage.worldId&&stage.walkable(spawn.x,spawn.z,stage.ground(spawn.x,spawn.z))
    jump=false;env=null;acc=0
    for(const origin of custom?[spawn,stage.spawn()]:[stage.spawn()]){
      yaw=origin.yaw-.38;pitch=.34;zoom=5.4;locked=true
      player={x:origin.x,z:origin.z,y:stage.ground(origin.x,origin.z)}
      target=player
      for(const delta of [0,.65,-.65,1.4,-1.4,Math.PI]){
        const facing=direction(origin.yaw+delta)
        const spot=stage.move(player.x,player.z,3.15*facing.x,3.15*facing.z,player.y)
        if(distance(spot,player)>distance(target,player))target=spot
        if(distance(target,player)>2.5)break
      }
      if(distance(target,player)>=1)break
    }
    if(distance(target,player)<1)throw Error('请为两名角色留出可通行的站位。')
    ;[hero,guest]=swapped?[models[1],models[0]]:models
    player.id=sim.cast[swapped?1:0].id
    target.id=sim.cast[swapped?0:1].id
    habitat.reset(player)
    hero.root.rotation.y=toward(player,target)
    guest.root.rotation.y=toward(target,player)
    set('#chapter',project.title+'　/　'+actorName(player.id))
    if(fallback.length)show(fallback.join('、')+' 使用示例素材',3)
    else if(swapped)show('扮演 '+actorName(player.id))
    ui.focus({preventScroll:true})
  }
  function talk(){
    if(!result.hidden)return
    if(distance(player,target)>4.5){show('靠近 '+actorName(target.id)+' 再交谈');return}
    const line=lines[cue%Math.max(1,lines.length)]
    cue++
    set('#speech b',actorName(line?.actor||target.id))
    set('#speech span',line?.text||'准备好了，来切磋吧。')
    audio.speak(line)
    talkUntil=time+clamp((line?.frames||80)/performance.fps,2,10)
    noticeUntil=0
    if(locked)hero.root.rotation.y=toward(player,target)
  }
  function lock(){locked=!locked;show(locked?'自动朝向同伴':'自由瞄准 · 沿镜头方向施放')}
  function changeRole(){swapped=!swapped;reset()}
  function cast(i,auto=false){
    if(!spells[i]||state.castId||!result.hidden||env?.motion.grounded===false)return
    command=spells[i].id
    chain=auto?{id:command,count:1,next:null}:null
    if(auto)show('连招　'+spells[i].name)
  }
  function update(dt){
    time+=dt
    let forward=Number(keys.has('KeyW'))-Number(keys.has('KeyS'))
    let side=Number(keys.has('KeyD'))-Number(keys.has('KeyA'))
    if(keys.has('ArrowLeft'))yaw+=dt*1.6
    if(keys.has('ArrowRight'))yaw-=dt*1.6
    const dir=direction(yaw),free=!state.castId&&!command
    const dx=free?dir.x*forward-dir.z*side:0,dz=free?dir.z*forward+dir.x*side:0
    const running=keys.has('ShiftLeft')||keys.has('ShiftRight')
    const next=habitat.move(dt,player,{x:dx,z:dz,speed:running?5.2:2.5,jump:jump&&free})
    jump=false
    motion=distance(next,player)>.0001
    if(distance(next,target)>.72||distance(next,target)>distance(player,target)){
      player.x=next.x;player.z=next.z
      if(motion&&(dx||dz))hero.root.rotation.y=Math.atan2(dx,dz)
    }else motion=false
    player.y=next.y
    // Keep the partner within conversational range. Impulses decay before voluntary motion resumes.
    const gap=distance(player,target)
    let follow=false
    if(!finishAt&&time>returnAt&&gap>2.75&&gap<18&&time>contact){
      const k=Math.min(gap-2.75,dt*1.23)/gap
      const next=stage.move(target.x,target.z,(player.x-target.x)*k,(player.z-target.z)*k,target.y)
      follow=distance(next,target)>.0001
      Object.assign(target,next)
    }
    if(time>contact)guest.root.rotation.y=toward(target,player)
    const angle=locked?toward(player,target):yaw
    if(chain?.next&&!state.castId&&time>=chain.next.due){
      command=chain.id=chain.next.id
      chain.next=null;chain.count++
      show('连招　'+chain.count+'　'+sim.skills.find(s=>s.id===command).name)
    }
    if(command)hero.root.rotation.y=angle
    const previous=state.castId
    const before=target
    state=sim.step(dt,{player,targets:[target],direction:direction(angle),cast:command})
    if(chain&&chain.count<12)for(const event of state.triggers){
      if(event.skillId!==chain.id||chain.next)continue
      const next=sim.nextSkill(event.skillId,event.when)
      if(next)chain.next={id:next.id,due:time+next.delay}
    }
    command=null
    player=state.player
    target=state.targets[0]
    if(!previous&&state.castId)castSeen=false
    if(state.hits.length){
      if(!castSeen)hits++
      castSeen=true
      contact=time+.48;returnAt=time+1.14
      for(const event of state.hits)fx.impact(event)
      talkUntil=0;audio.stop()
      show('命中　'+hits+' / 2')
    }
    if(time<returnAt)travel+=distance(before,target)
    if(previous&&!state.castId&&!castSeen&&!state.shots.length)show('落空　靠近或调整方向')
    if(cue>0&&hits>=2&&!finishAt)finishAt=time+1.05
    if(finishAt&&time>=finishAt){
      result.hidden=false
      set('#result p','命中 '+hits+' 次　·　同伴受力移动 '+travel.toFixed(2)+' 米')
      noticeUntil=talkUntil=0
    }
    const skill=sim.skills.find(s=>s.id===state.castId)
    habitat.beforePose()
    hero.root.position.copy(player);guest.root.position.copy(target)
    const action=skill?'cast':motion?'walk':'idle',partner=time<contact?'hit':follow?'walk':'idle'
    hero.update(dt,action,skill?{...skill,duration:state.duration,elapsed:state.elapsed}:undefined)
    guest.update(dt,partner)
    const events=state.hits.map(e=>({...e,type:'hit'}))
    for(const t of state.triggers)if(t.when==='release'){
      const d=direction(hero.root.rotation.y),s=sim.skills.find(q=>q.id===t.skillId)
      const center=stage.sight(player.x,player.z,d.x*1.15,d.z*1.15,player.y)
      events.push({...center,skillId:t.skillId,type:'cast',radius:s?.reach})
    }
    env=habitat.step(dt,[{actor:hero,point:player,action},{actor:guest,point:target,action:partner}],events,next)
  }
  function render(dt){
    const d=direction(yaw),space=zoom*Math.cos(pitch)
    const pivot={x:player.x+d.x*.86,z:player.z+d.z*.86}
    const eye=(stage.sight??stage.move)(player.x,player.z,-d.x*(space-.86),-d.z*(space-.86),player.y)
    const height=player.y+1.06+Math.sin(pitch)*zoom
    camera.position.set(eye.x,Math.max(height,eye.y+.65),eye.z)
    aim.set(pivot.x,player.y+1.06,pivot.z)
    camera.lookAt(aim)
    fx.draw(dt,hero.root,guest.root,locked,state,sim.skills.find(s=>s.id===state.castId))
    habitat.draw(dt)
    stage.render()
    if(env){
      const {site,wind,zones,marks,frame,travel:meters,motion:m}=env
      const status=m.swimming?'游泳':m.grounded?materials[site.material]:'腾空'
      set('#environmentInfo',status+'　风 '+Math.hypot(wind.x,wind.z).toFixed(1)+' m/s')
      Object.assign(ui.dataset,{material:site.material,zones,marks,prints:env.prints,grounded:m.grounded,meters:meters.toFixed(2),frame})
    }
    const gap=distance(player,target)
    pin.set(target.x,target.y+2.06,target.z).project(camera)
    tag.hidden=pin.z>1||pin.z< -1||Math.abs(pin.x)>.97||Math.abs(pin.y)>.98
    tag.style.left=50*(1+pin.x)+'%';tag.style.top=50*(1-pin.y)+'%'
    tag.classList.toggle('locked',locked)
    set('#tag',actorName(target.id)+'　'+gap.toFixed(1)+' m')
    set('#goal',!cue?'与'+actorName(target.id)+'交谈':'切磋命中　'+Math.min(hits,2)+' / 2')
    set('#hint',!cue?(gap>4.5?'向同伴靠近':'按 E 交谈，再按一次继续对白'):'按数字键或点击技能　·　'+(locked?'自动朝向':'自由瞄准'))
    speech.hidden=time>=talkUntil||!result.hidden
    $('#outcome').style.opacity=time<noticeUntil&&speech.hidden?'1':'0'
    $('#lock').classList.toggle('selected',locked)
    for(const button of $('#spells').children)button.classList.toggle('casting',button.dataset.id===state.castId)
    ui.dataset.hits=String(hits)
    ui.dataset.cast=state.castId||''
    ui.dataset.travel=travel.toFixed(4)
    ui.dataset.distance=gap.toFixed(3)
  }
  function animate(now){
    try{
      const dt=last?clamp((now-last)/1000,0,.25):0
      last=now
      if(!paused&&result.hidden){
        acc+=dt
        while(acc>=fixed){update(fixed);acc-=fixed}
        render(dt)
      }
      request=requestAnimationFrame(animate)
    }catch(e){console.error(e);leave(null,e.message)}
  }
  function dispose(){
    controller.abort();cancelAnimationFrame(request)
    $('#environmentPreview').hidden=true
    panel?.dispose();habitat?.dispose();audio.close();fx?.dispose();sim.dispose()
    for(const a of models??[]){scene.remove(a.root);a.dispose()}
    stage.end()
    $('#spells').replaceChildren()
  }
  try{
    const {actors}=await stage.canvas.ownerDocument.defaultView.directorActors()
    models=await actors(T,scene,npc,skill)
    if(!models[1]||!sim.cast[1])throw Error('试玩需要两名演员。')
    stage.begin()
    const {createHabitat}=await stage.canvas.ownerDocument.defaultView.directorEnvironment()
    habitat=createHabitat(stage,sdk,accepted)
    fx=visuals(T,scene)
    reset()
    function pause(){
      paused=editing||document.hidden;last=0;keys.clear();drag=null;jump=false
      if(paused)audio.stop()
      habitat.pause(paused)
    }
    const pending=value=>{changed=value;$('#environmentPreview').hidden=!value}
    panel=createPanel({skills:sim.skills,read:()=>habitat.config,
      place:()=>({x:player.x,z:player.z,yaw:hero.root.rotation.y,worldId:stage.worldId}),
      preview:config=>{habitat.configure(config,player);pending(true)},
      leave:()=>{editing=false;pause();ui.focus({preventScroll:true})}})
    function settings(){
      if(!result.hidden||editing)return
      editing=true;pause();panel.open()
    }
    function abandon(){habitat.configure(accepted,player);pending(false);show('已恢复原环境')}
    function exit(dest){
      if(changed){abandon();return}
      leave(dest)
    }
    on($('#nature'),'click',settings)
    bind('#approveEnvironment',()=>{
      accepted=habitat.config;saveEnvironment(accepted);pending(false)
      show('已采用 · 返回创作后保存工程')
    })
    bind('#undoEnvironment',abandon)
    $('#quest').title=sim.physics.label
    for(const [i,s] of spells.entries()){
      const button=document.createElement('button')
      button.style.setProperty('--tint',s.color)
      button.title=s.name+'　范围 '+s.reach.toFixed(2)+' m'
      button.dataset.id=s.id
      const key=document.createElement('kbd'),name=document.createElement('span')
      key.textContent=String(i+1);name.textContent=s.name
      button.append(key,name)
      on(button,'click',()=>{cast(i);ui.focus()})
      $('#spells').append(button)
    }
    bind('#edit',()=>exit())
    bind('#retry',reset);bind('#again',reset)
    bind('#tune',()=>exit('skill'))
    bind('#role',changeRole);bind('#lock',lock);bind('#talk',talk)
    bind('#chain',()=>cast(0,true))
    on(window,'keydown',e=>{
      if(editing||e.metaKey||e.ctrlKey||e.altKey)return
      habitat.unlock()
      e.preventDefault()
      keys.add(e.code)
      if(e.repeat)return
      const fn={Escape:()=>exit(),KeyG:settings,KeyF:()=>{jump=true},KeyR:reset,KeyE:talk,KeyQ:lock,Tab:changeRole,Space:()=>cast(0,true)}[e.code]
      if(fn)fn()
      else if(e.code.startsWith('Digit'))cast(+e.code.slice(5)-1)
    })
    on(window,'keyup',e=>keys.delete(e.code))
    on(window,'blur',()=>{keys.clear();drag=null})
    on(document,'visibilitychange',pause)
    on(ui,'pointerdown',e=>{
      habitat.unlock()
      if(e.target.closest('button,#result'))return
      ui.setPointerCapture(e.pointerId)
      drag=[e.clientX,e.clientY]
    })
    on(ui,'pointermove',e=>{
      if(!drag)return
      yaw-=(e.clientX-drag[0])*.005
      pitch=clamp(pitch+(e.clientY-drag[1])*.004,.14,1.04)
      drag=[e.clientX,e.clientY]
    })
    on(ui,'lostpointercapture',()=>{drag=null})
    on(ui,'wheel',e=>{e.preventDefault();zoom=clamp(zoom+e.deltaY*.004,3.2,10)})
    update(fixed);render(0);request=requestAnimationFrame(animate)
    return {dispose}
  }catch(e){dispose();throw e}
}
