// Original procedural sounds, rendered on demand into a small shared bank.
// Short grains run at 24 kHz. Web Audio resamples and places each source.
const rate=24000
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v))
const tau=2*Math.PI
const rigid={
  stone:[398,1220,2170,.043],wood:[185,435,792,.088],metal:[470,1262,2054,.18]
}

function synth(context,kind,material,variant){
  let seed=variant+51
  for(const c of kind+material)seed=Math.imul(seed^c.charCodeAt(0),16777619)
  const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  const length=kind==='hit' ? .86:kind==='splash' ? .56:kind==='brush' ? .28:.41
  const buffer=context.createBuffer(1,Math.ceil(rate*length),rate)
  const data=buffer.getChannelData(0)
  // Damped resonator fed by noise or a gliding partial. Seconds and Hz.
  function pulse(at,seconds,amp,hz,width,attack=.002,end=hz){
    const start=Math.round(at*rate),n=Math.min(Math.ceil(seconds*rate),data.length-start)
    const w=tau*hz/rate,r=Math.exp(-Math.PI*width/rate)
    const a=2*r*Math.cos(w),b=r*r,g=Math.sin(w)*Math.sqrt(6*(1-b))
    const fall=Math.exp(-5/n),slope=tau*(end-hz)/(n*rate)
    let x=0,y=0,env=amp,phase=0
    for(let k=0;k<n;k++){
      let v
      if(width){
        v=a*x-b*y+g*(2*rnd()-1)
        y=x;x=v
      }else{
        phase+=w+slope*k;v=Math.sin(phase)
      }
      data[start+k]+=env*v*Math.min(1,k/(rate*attack),(n-k)/30)
      env*=fall
    }
  }
  function grains(count,span,hz,width,amp,seconds,offset=0){
    for(let i=0;i<count;i++){
      const t=rnd()
      pulse(offset+span*t*t,seconds*(.55+rnd()),amp*(.28+.72*rnd())*(1-.46*t),
        hz*(.64+.79*rnd()),width,.0006+.001*rnd())
    }
  }
  if(kind==='splash'){
    pulse(0,.28,.28,430,390,.014)
    pulse(.017,.29,.14,1500,1700,.024)
    grains(38,.34,3050,1800,.103,.044,.012)
    for(let i=0;i<19;i++){
      const f=530+rnd()**2*2600
      pulse(.02+.35*rnd()**1.6,.028+.038*rnd(),.05+.082*rnd(),f,0,.001,f*1.58)
    }
  }else if(kind==='brush'){
    pulse(0,.235,.18,3100,2100,.042)
    grains(16,.19,3950,1400,.098,.043)
    pulse(.062,.207,.16,1450,1400,.036)
  }else if(kind==='hit'){
    pulse(0,.093,.37,1880,1460,.001)
    pulse(0,.24,.82,155,0,.004,42)
    pulse(.01,.58,.48,74,64,.009)
    pulse(.03,.7,.17,320,340,.028)
    pulse(.012,.49,.12,715,0,.002,438)
    grains(22,.47,2450,1450,.15,.075,.025)
  }else{
    const heavy=kind==='land',lift=kind==='jump',soft=lift ? .27:1
    const toe=lift ? .012:.044+.023*rnd()
    // Heel mass and toe roll. The contact noise masks isolated pitched modes.
    pulse(0,heavy ? .25:.145,.45*soft,heavy?102:145,65,.004)
    pulse(0,.125,.22*soft,257,220,.002)
    pulse(toe,.132,.25,208,165,.006)
    if(heavy)pulse(.024,.31,.44,84,0,.008,48)
    const modes=rigid[material]
    if(modes){
      const [f,g,h,tail]=modes
      for(const [t,weight] of [[0,soft],[toe,.56]]){
        pulse(t,.057,.27*weight,material==='stone'?2260:1220,1160,.001)
        pulse(t,tail*1.45,.38*weight,f,0,.001)
        pulse(t,tail,.25*weight,g,0,.001)
        pulse(t,tail*.82,.16*weight,h,0,.001)
      }
    }else if(material==='snow'){
      grains(45,.172,1570,630,.19,.039)
      pulse(.016,.26,.22,720,480,.032)
      pulse(toe,.19,.09,940,0,.032,1540)
    }else if(material==='sand'){
      pulse(.004,.24,.32,1310,1630,.013)
      pulse(toe,.253,.2,2940,2300,.028)
      grains(36,.155,3410,2360,.075,.023)
    }else if(material==='leaves'){
      grains(31,.213,3350,1320,.26,.046)
      grains(14,.184,1180,870,.17,.049,.019)
    }else if(material==='gravel'){
      grains(17,.148,1790,470,.24,.046)
      grains(8,.134,505,270,.21,.065,toe)
    }else if(material==='grass'){
      pulse(.007,.223,.2,1570,1300,.019)
      grains(22,.135,3290,1830,.13,.042,.009)
    }else if(material==='mud'||material==='water'){
      pulse(.017,.2,.32,350,215,.009)
      grains(14,.115,920,660,.18,.054)
      for(let i=0;i<6;i++)pulse(toe+rnd()*.07,.084,.092,300+180*rnd(),0,.005,790)
    }else if(material==='cloth'){
      pulse(.026,.22,.16,638,510,.03)
    }else{
      pulse(.004,.17,.21,710,570,.007)
      grains(14,.092,2330,1200,.105,.039)
    }
  }
  const energy=({brush:.044,splash:.068,hit:.164,land:.11,jump:.06})[kind] ?? .088
  // Remove slow cone excursion from the low-frequency attack before balancing.
  let slow=0
  for(let i=0;i<data.length;i++){
    slow+=.014*(data[i]-slow)
    data[i]-=slow
  }
  normalize(data,energy,.12*rate)
  return buffer
}

function normalize(data,rms,n=data.length){
  let peak=0,power=0
  for(let i=0;i<data.length;i++){
    const v=data[i]
    peak=Math.max(peak,Math.abs(v))
    power+=v*v
  }
  const gain=Math.min(.67/Math.max(peak,1e-6),rms*Math.sqrt(n/Math.max(power,1e-8)))
  for(let i=0;i<data.length;i++)data[i]*=gain
}

// Independent stereo noise fields. Crossfade the extra tail into the loop start.
function ambience(context,rain){
  const hz=rain?22050:12000,n=Math.floor(hz*(rain?3.31:4.73)),overlap=1200
  const buffer=context.createBuffer(2,n,hz)
  let seed=rain?12355:39485
  for(let c=0;c<2;c++){
    const x=new Float32Array(n+overlap),out=buffer.getChannelData(c)
    let bass=0,mid=0,low=0,tick=0
    const scale=rate/hz
    for(let i=0;i<x.length;i++){
      seed=(Math.imul(1664525,seed)+1013904223)|0
      const w=seed/2147483648
      mid+=.48*(w-mid);bass+=.059*scale*(w-bass);low+=.016*scale*(bass-low)
      if(rain){
        if(w>.995)tick=.92+((seed&255)/255-.5)*1.56
        tick*=.989
        x[i]=(mid-low)*(.57+tick)+.63*(bass-low)
      }else{
        if((i&63)===0)tick=1+.26*Math.sin(i*.000256+c)
        x[i]=(bass-low+.057*(mid-bass))*tick
      }
    }
    out.set(x.subarray(0,n))
    for(let i=0;i<overlap;i++){
      const a=i/overlap
      out[i]=(a*x[i]+(1-a)*x[n+i])/Math.hypot(a,1-a)
    }
    normalize(out,rain ? .015:.022)
  }
  return buffer
}

/** The player is the listener, camera orientation controls left and right.
 * Supplying an existing Web Audio context leaves its lifetime to the caller. */
export function createFoleyView(stage,options={}){
  const {camera,THREE:T}=stage
  const surface=options.surface??((x,z)=>stage.surface?.(x,z)??{height:stage.ground?.(x,z)??0})
  const occluded=options.occluded??(stage.sight?((a,b)=>{
    const end=stage.sight(a.x,a.z,b.x-a.x,b.z-a.z,a.y-1.48)
    return end&&Math.hypot(end.x-b.x,end.z-b.z)>.24?1:0
  }):undefined)
  const model=options.createFoley({surface,occluded,rules:options.rules,seed:options.seed})
  const direction=T?.Vector3?new T.Vector3():null
  const bank=new Map(),voices=new Set(),loops=new Map(),pending=new Map()
  const doc=stage.canvas?.ownerDocument
  let ctx,master,bus,paused=false,idle=true,disposed=false,lastTick=-Infinity
  let volume=.74
  const muted=()=>paused||idle||doc?.hidden||volume===0
  function gate(){
    if(!master)return
    const now=ctx.currentTime
    master.gain.cancelScheduledValues(now)
    master.gain.setTargetAtTime(muted()?0:volume,now,.008)
    if(!muted())master.gain.setTargetAtTime(0,Math.max(now,lastTick+.32),.024)
  }
  function setVolume(value){
    if(disposed||!Number.isFinite(value))return
    volume=clamp(value)
    gate()
  }
  setVolume(options.volume)
  function setPaused(value=true){
    paused=!!value
    gate()
  }
  function unlock(){
    if(disposed)return Promise.resolve(false)
    try{
      if(!ctx){
        const Audio=globalThis.AudioContext??globalThis.webkitAudioContext
        if(!options.context&&!Audio)return Promise.resolve(false)
        ctx=options.context??new Audio({latencyHint:'interactive'})
        master=ctx.createGain()
        master.gain.value=0
        bus=ctx.createDynamicsCompressor()
        bus.threshold.value=-12;bus.knee.value=10;bus.ratio.value=9
        bus.attack.value=.002;bus.release.value=.13
        // Leave isolated footsteps linear. A smooth knee catches correlated
        // impacts that can still exceed full scale during compressor attack.
        const pad=ctx.createGain(),safety=ctx.createWaveShaper()
        pad.gain.value=.25
        safety.curve=Float32Array.from({length:2049},(_,i)=>{
          const a=(i-1024)/256
          return Math.abs(a)<=.6?a:Math.sign(a)*(.6+.3*Math.tanh((Math.abs(a)-.6)/.3))
        })
        bus.connect(pad).connect(safety).connect(master).connect(options.destination??ctx.destination)
        gate()
      }
      if(ctx.startRendering||ctx.state==='running')return Promise.resolve(true)
      return ctx.resume().then(()=>ctx.state==='running',()=>false)
    }catch{return Promise.resolve(false)}
  }
  function release(voice){
    voices.delete(voice)
    voice.source.onended=null
    voice.source.disconnect()
    voice.filter?.disconnect()
    voice.pan.disconnect()
    voice.level.disconnect()
  }
  function start(buffer,loop){
    const source=ctx.createBufferSource(),pan=ctx.createStereoPanner(),level=ctx.createGain()
    source.buffer=buffer;source.loop=loop
    const filter=loop?null:ctx.createBiquadFilter()
    if(filter){
      filter.type='lowpass';filter.Q.value=-2
      source.connect(filter).connect(pan)
    }else source.connect(pan)
    pan.connect(level).connect(bus)
    return {source,filter,pan,level}
  }
  function play(cue,multiplier){
    if(voices.size>=24){
      let lowest
      for(const v of voices)if(!lowest||v.weight<lowest.weight)lowest=v
      if(lowest.weight>=cue.gain)return
      lowest.source.stop()
      release(lowest)
    }
    const mat=['step','land','jump'].includes(cue.type)?cue.material:''
    const key=cue.type+':'+mat+':'+cue.variant
    if(!bank.has(key))bank.set(key,synth(ctx,cue.type,mat,cue.variant))
    const voice=start(bank.get(key),false)
    voice.source.playbackRate.value=cue.pitch
    voice.pan.pan.value=cue.pan
    voice.filter.frequency.value=Math.min(ctx.sampleRate*.45,cue.cutoff)
    voice.weight=cue.gain
    voice.level.gain.value=cue.gain*multiplier
    voices.add(voice)
    voice.source.onended=()=>release(voice)
    voice.source.start()
  }
  function bed(kind,amount,pan){
    let track=loops.get(kind)
    if(!track){
      if(amount<.002)return
      if(!bank.has(kind)){
        // A live host may issue several fixed updates per animation frame. Build
        // each long noise field in its own idle slot, then fade it in next tick.
        const fill=()=>{
          pending.delete(kind)
          if(!disposed)bank.set(kind,ambience(ctx,kind==='rain'))
        }
        if(ctx.startRendering)fill()
        else{
          if(!pending.has(kind)){
            const job=globalThis.requestIdleCallback?
              requestIdleCallback(fill,{timeout:95}):setTimeout(fill,0)
            pending.set(kind,job)
          }
          return
        }
      }
      track=start(bank.get(kind),true)
      track.level.gain.value=0
      loops.set(kind,track)
      track.source.start()
    }
    const t=ctx.currentTime
    if(track.amount==null||Math.abs(track.amount-amount)>.002||(!amount&&track.amount)){
      track.amount=amount
      track.level.gain.setTargetAtTime(amount,t,.16)
      track.source.playbackRate.setTargetAtTime(.92+.15*amount,t,.3)
    }
    if(track.side==null||Math.abs(track.side-pan)>.01){
      track.side=pan
      track.pan.pan.setTargetAtTime(pan,t,.2)
    }
  }
  function step(dt,input={}){
    if(disposed)return
    if(!(dt>0)||paused){
      if(!idle){idle=true;gate()}
      return
    }
    let listener=input.listener
    if(!listener){
      const a=input.actors?.[0]
      let yaw=a?.yaw??0
      if(camera?.getWorldDirection&&direction){
        camera.getWorldDirection(direction)
        if(Math.hypot(direction.x,direction.z)>.001)yaw=Math.atan2(direction.x,direction.z)
      }
      const p=a??camera?.position
      if(p)listener={x:p.x,y:(p.y??0)+(a?1.48:0),z:p.z,yaw}
    }
    const frame=model.step(dt,{...input,listener})
    if(!ctx||(!ctx.startRendering&&ctx.state!=='running'))return frame
    const now=ctx.currentTime
    // Stop ambient sound even if the host simply stops calling step on pause.
    if(idle||now-lastTick>.09){
      idle=false;lastTick=now
      gate()
    }
    if(!muted()){
      bed('wind',frame.wind,frame.pan)
      bed('rain',frame.rain,0)
      const count=frame.cues.reduce((n,c)=>n+Number(c.type==='hit'),0)
      const scale=1/Math.sqrt(Math.max(1,count))
      for(const cue of frame.cues)play(cue,cue.type==='hit'?scale:1)
    }
    return frame
  }
  function reset(){
    if(disposed)return
    model.reset()
    for(const job of pending.values()){
      if(globalThis.requestIdleCallback)cancelIdleCallback(job)
      else clearTimeout(job)
    }
    pending.clear()
    idle=true;lastTick=-Infinity;gate()
    for(const v of [...voices,...loops.values()]){
      v.source.stop()
      release(v)
    }
    loops.clear()
  }
  function dispose(){
    if(disposed)return
    reset()
    disposed=true
    doc?.removeEventListener?.('visibilitychange',gate)
    model.dispose()
    bank.clear()
    master?.disconnect();bus?.disconnect()
    if(ctx&&!options.context)ctx.close().catch(()=>{})
    ctx=master=bus=null
  }
  doc?.addEventListener?.('visibilitychange',gate)
  return {step,unlock,setVolume,setPaused,reset,dispose,setRules:model.setRules,
    get activeVoices(){return voices.size},get volume(){return volume}}
}
