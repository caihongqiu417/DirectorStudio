// Original score and world sound, rendered offline at 24 kHz mono. The caller
// mixes the spoken PCM and applies dialogue ducking after the room tail.
import {choreograph,directing,driveContacts} from '../sdk/director.mjs'
const hz=24000, tau=2*Math.PI
const {sin,cos,min,max,round,pow,exp}=Math
const sample=t=>round(hz*t)
const clamp=u=>max(0,min(1,u))
const smooth=u=>(u=clamp(u),u*u*(3-2*u))
const pitch=n=>440*pow(2,(n-69)/12)
function dice(seed){
  return ()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
}

// A downward pitch transient for resonating membranes. With fall=0 the same
// partial can ring on as one of the modes of a stone, bell or glass fragment.
function partial(out,at,f,gain,rise,decay,fall=0,glide=.035){
  const start=sample(at),attack=max(1,sample(rise))
  const n=min(out.length-start,attack+sample(6.5*decay))
  const rate=tau*f/hz,drift=exp(-1/(hz*glide)),loss=exp(-1/(hz*decay))
  let angle=0,extra=fall*tau/hz,j=0
  const transient=fall?min(sample(6*glide),n):0
  for(;j<transient;j++){
    angle+=rate+extra;extra*=drift
    if(j>=attack)gain*=loss
    if(start+j>=0)out[start+j]+=gain*(j<attack?j/attack:1)*sin(angle)
  }
  let v=sin(angle),last=sin(angle-rate)
  const k=2*cos(rate)
  for(;j<n;j++){
    const next=k*v-last
    last=v;v=next
    if(j>=attack)gain*=loss
    if(start+j>=0)out[start+j]+=gain*(j<attack?j/attack:1)*v
  }
}

// Filter short grains of air, fabric and grit. Recalculate the swept band
// once every 2 ms while keeping the filter memory across grains.
function air(out,rnd,at,length,peak,from,to,gain,q=.72){
  const start=sample(at),count=sample(length),n=min(count,out.length-start)
  let z1=0,z2=0,b=0,a1=0,a2=0
  for(let j=0;j<n;j++){
    const u=j/count
    if(j%96===0){
      const w=tau/hz*from*pow(to/from,smooth(u))
      const alpha=sin(w)/(2*q)
      b=alpha/(1+alpha);a1=-2*cos(w)/(1+alpha);a2=1-2*b
    }
    const x=(rnd()*2-1)*b,y=x+z1
    z1=z2-a1*y;z2=-x-a2*y
    const k=u<peak?u/peak:(1-u)/(1-peak)
    if(start+j>=0)out[start+j]+=y*gain*k*k
  }
}

// Bowed string and low wordless vowel spectra. The tables are independent of
// the take. Limit each bank below Nyquist at its highest played pitch.
const size=2048,tables=new Map()
function wave(note,voice){
  const key=voice+':'+note
  if(tables.has(key))return tables.get(key)
  const table=new Float32Array(size+1),f=pitch(note)
  const formant=(x,centre,width)=>exp(-(((x-centre)/width)**2))
  let energy=0
  for(let h=1;h<=min(47,Math.floor(5100/f));h++){
    const harmonic=f*h
    const a=voice==='choir'?
      (.2+1.6*formant(harmonic,460,133)+.79*formant(harmonic,910,175)+.23*formant(harmonic,2440,270))/h:
      (.82+.29*cos(h*1.71)+.54*formant(harmonic,523,245)+.47*formant(harmonic,2140,533))/
      (pow(h,1.15)*(1+(harmonic/3410)**2))
    energy+=a*a
    const step=tau*h/size,k=2*cos(step),phase=.08*cos(h*2.2)
    let v=sin(phase),last=sin(phase-step)
    for(let j=0;j<size;j++){
      table[j]+=a*v
      const next=k*v-last
      last=v;v=next
    }
  }
  const scale=1/Math.sqrt(energy)
  for(let j=0;j<size;j++)table[j]*=scale
  table[size]=table[0]
  tables.set(key,table)
  return table
}
function section(out,rnd,at,note,duration,gain,voice='bow',short=false){
  const table=wave(note,voice),players=short?3:5,f=pitch(note)
  // Strings and voices are band limited. Render the players together at 12 kHz,
  // then interpolate the section once, leaving the attacks of the foley intact.
  const n=round(sample(duration)/2),attack=min(n*.45,sample(short?.023:voice==='choir'?.69:.26)/2)
  const tail=min(n*.59,sample(short?.22:.47)/2)
  const voices=new Float32Array(n),start=sample(at)
  for(let k=0;k<players;k++){
    const lead=round(sample(rnd()*(short?.018:.052))/2)
    const detune=(k-(players-1)*.5)*.0027+.0013*(rnd()-.5)
    const base=f*(1+detune)*size*2/hz,depth=base*(.003+.0043*rnd())
    const rate=(4.3+1.5*rnd())*tau*2/hz,phase=rnd()*tau
    let angle=rnd()*size,vibrato=0,bow=1
    for(let j=lead;j<n;j++){
      if((j-lead)%64===0){
        vibrato=depth*sin(rate*j+phase)*smooth(j/2720)-base*.017*smooth(1-j/2100)
        bow=1+.125*sin(j*.003+phase)+.1*sin(j*.00157+phase)
      }
      angle+=base+vibrato
      if(angle>=size)angle-=size
      const index=angle|0
      voices[j]+=bow*(table[index]+(angle-index)*(table[index+1]-table[index]))
    }
  }
  const level=gain/Math.sqrt(players)
  let prev=0
  for(let j=0,i=start;j<n&&i<out.length;j++,i+=2){
    const envelope=smooth(j/attack)*smooth((n-j)/tail)
    const v=level*voices[j]*envelope*(short?1-.56*j/n:.69+.31*j/n)
    if(i>0)out[i-1]+=(v+prev)*.5
    if(i>=0)out[i]+=v
    prev=v
  }
  if(voice==='bow')air(out,rnd,at,min(.25,duration),.17,1880,670,gain*.49)
}
function drum(out,rnd,t,f,v){
  partial(out,t,f,v,.003,.24,f*.92,.042)
  partial(out,t+.003,1.51*f,v*.59,.005,.172,1.08*f,.032)
  partial(out,t,2.16*f,v*.41,.002,.104,.57*f)
  partial(out,t+.01,4.29*f,v*.19,.002,.061)
  air(out,rnd,t,.102,.055,1770,182,v*1.95)
  air(out,rnd,t+.017,.61,.08,250,71,v*1.32)
}
function chime(out,t,f,v,decay=1){
  for(const [ratio,amount,tail] of [[1,1,1],[2.006,.48,.89],[2.71,.15,.31],[3.98,.19,.4],[5.63,.13,.19]]){
    if(f*ratio<9900)partial(out,t,f*ratio,v*amount,.004,decay*tail)
  }
}

// Punctuate the change from action to the final conversation. Low beating
// bronze modes remain after the upper partials of the strike have fallen away.
function toll(out,t){
  for(const [f,v,tail] of [[73.1,.069,1.8],[145.8,.088,1.56],[147.1,.069,1.41],
    [175.7,.047,1.03],[219.7,.032,.89],[295.1,.049,.98],[401,.034,.53],
    [563,.026,.38],[853,.024,.23],[1161,.022,.13],[1567,.013,.12]])
    partial(out,t,f,v,.005,tail)
  air(out,dice(191),t,.117,.046,1103,276,.185)
}

function accents(take){
  const fantasy=take.genre==='fantasy'
  return take.cues.map(c=>{
    const {kind='talk',release,arrival,result='unknown',down,strength}=fantasy?directing(take,c):c.director??{}
    const at=c.frame/take.fps,d=c.frames/take.fps
    const start=Number.isFinite(release)?release:d*.52
    const end=Number.isFinite(arrival)?arrival:start
    const intensity=({talk:.14,ready:.29,charge:.49,cast:.81,evade:.74,drive:.93,brace:.73,impact:1})[kind]??.18
    const flights=[]
    let steps=[]
    if((kind==='drive'||fantasy&&kind!=='talk')&&take.cast?.length){
      const {a,b,poses}=choreograph(take,c.frame)
      if(kind==='drive'&&poses[a]?.step&&!poses[a].step.peak)steps=driveContacts
      // At local time zero the ages are signed offsets from the actual
      // takeoff and landing, including dodges and jumps clipped by the cut.
      if(fantasy)for(const [i,{step}] of poses.entries()){
        if(!step?.peak)continue
        const recoil=i===b&&result==='hit'
        flights.push({lift:at-step.takeoffAge,land:at-step.landingAge,
          peak:step.peak,recoil,down:recoil&&down})
      }
    }
    return {at,d,kind,result,intensity,steps,flights,fantasy,skill:c.skill,strength,
      fire:start>=0&&start<d?at+start:null,
      contact:end>=0&&end<d?at+end:null}
  })
}

// Global 8-quaver bars, grouped 3+3+2. Aim the tonic return at the last
// confirmed accent if it falls late enough. A camera cut never resets a note.
function orchestra(out,events,fantasy){
  const rnd=dice(822),length=out.length/hz
  const climax=events.findLast(e=>e.result==='hit'&&e.contact>length*.58)?.contact
  const span=climax??length,bar=span/max(1,round(span/2.74)),step=bar/8
  const gain=new Float32Array(Math.ceil(length*100)+1).fill(.14)
  for(const e of events){
    for(let j=max(0,round((e.at-.49)*100));j<min(gain.length,round((e.at+e.d+.45)*100));j++){
      const dt=j*.01-e.at
      gain[j]=max(gain[j],e.intensity*smooth(1+dt/.49)*smooth(1+(e.d-dt)/.45))
    }
  }
  const changes=[
    [38,45,53,57],[34,41,50,53],[31,38,46,50],[33,40,49,52],
    [38,45,50,53],[36,43,48,52],[39,46,51,55],[33,40,49,55]
  ]
  const melody=[[62,57,58],[65,62,60],[58,57,53],[52,57,61]]
  for(let b=0;b*bar<length-.01;b++){
    const t=b*bar,resolve=climax!==undefined&&t>=climax-.01
    const [bass,fifth,middle,high]=changes[resolve?0:b%8]
    const energy=gain[min(gain.length-1,round((t+.45*bar)*100))]
    section(out,rnd,t,bass,bar+.35,.049)
    section(out,rnd,t+.032,fifth,bar+.38,.026)
    section(out,rnd,t-.09,middle,bar+.52,.027,'choir')
    section(out,rnd,t+.17,high,bar+.39,.018,'choir')
    // A picked answer to the lower strings. Keep the offbeats light and
    // let the last chord ring without continuing the pulse under dialogue.
    if(fantasy&&energy>.48){
      const notes=resolve?[bass+12,fifth+12,middle+12,high+12]:
        [middle+12,high+12,fifth+24,high+12,middle+12,fifth+12,middle+12,high+12]
      for(const [k,note] of notes.entries()){
        const at=t+(resolve?.44*k+.54:k+.5)*step,f=pitch(note)
        const v=energy*(k%3===0?.035:.022)
        partial(out,at,f,v,.002,resolve?.55:.13,.025*f,.016)
        partial(out,at+.004,2.003*f,v*.45,.002,.09)
        partial(out,at,3.01*f,v*.3,.001,.036)
      }
    }
    if(resolve){
      chime(out,t+.12,pitch(74),.015,1.24)
      section(out,rnd,t,62,bar,.021)
      continue
    }
    // The answering phrase is shorter and partly submerged behind the action.
    const [first,second,last]=melody[b%4]
    section(out,rnd,t+.09,first,step*3.7,.032)
    section(out,rnd,t+3.18*step,second,step*2.5,.026)
    section(out,rnd,t+5.27*step,last,step*3.15,.031)
    if(b%2===0){
      chime(out,t+.19,pitch(first+12),.022,.77)
      chime(out,t+3.21*step,pitch(second+12),.013,.43)
      chime(out,t+5.27*step,pitch(last+12),.019,.5)
    }
    if(energy>.55){
      section(out,rnd,t+3.21*step,second+12,step*3.11,.012)
      section(out,rnd,t+5.72*step,last+12,step*2.36,.014)
    }
    if(energy<.34)continue
    for(const k of [0,2,3,5,6,7]){
      const strong=k===0||k===3||k===6
      if(!strong&&energy<.62)continue
      const when=t+k*step+(k===5?.011:0)
      const note=k===2||k===7?fifth:k===5?bass+12:bass
      section(out,rnd,when,note+12,step*(strong?1.24:.87),energy*(strong?.046:.028),'bow',true)
      if(strong)drum(out,rnd,when,k===0?54:81,(k===0?.133:.069)*energy)
    }
  }
  // Leave air before release and a little room after the actual contact.
  for(let j=0;j<gain.length;j++)gain[j]=.54+.68*gain[j]
  for(const {kind,fire,contact,result} of events){
    const dip=(when,rise,tail,depth)=>{
      if(when===null)return
      for(let j=max(0,round((when-rise)*100));j<min(gain.length,round((when+tail)*100));j++){
        const dt=j*.01-when
        gain[j]*=1-depth*smooth(dt<0?1+dt/rise:1-dt/tail)
      }
    }
    if(kind==='cast')dip(fire,.23,.21,.72)
    if(result==='hit'||result==='block')dip(contact,.09,.59,.76)
  }
  const last=events.findLastIndex(e=>!['talk','ready'].includes(e.kind))
  const ending=events[last+1]
  const cadence=last>=0&&ending&&events[last].contact!==null&&['hit','block'].includes(events[last].result)
  if(cadence){
    const at=ending.at-.053
    for(let j=max(0,round((at-.23)*100));j<gain.length;j++){
      const dt=j*.01-at
      gain[j]*=1-.84*smooth(1+dt/.23)*(1-smooth((dt-1.3)/2.1))
    }
  }
  for(let i=0;i<out.length;i++){
    const u=i/240,j=u|0
    out[i]*=gain[j]+(gain[j+1]-gain[j])*(u-j)
  }
  if(cadence)toll(out,ending.at-.053)
}

function wind(out){
  const rnd=dice(1061)
  let near=0,low=0,tide=0,breath=0
  for(let j=0;j<out.length;j++){
    const noise=rnd()-.5
    near+=.18*(noise-near);low+=.031*(noise-low)
    tide+=.005*(low-tide)
    if(!(j&255))breath=.83+.29*sin(j*.000091)+.22*sin(j*.00017)
    out[j]+=(.026*(near-low)+.118*(low-tide))*breath
  }
  for(let t=.05;t<out.length/hz;t+=.41+rnd()*1.6){
    air(out,rnd,t,1+rnd()*2,.52,92,410,.037)
    air(out,rnd,t+.13,.82,.12,1840,660,.01)
  }
}

// Continuous river under a thin wash of rain. Keep most of the energy
// below speech and leave room for consonants between the scattered taps.
// Work in take seconds, independent of shot cuts and the action RNG.
function riverRain(out){
  const noise=dice(6149),drops=dice(3323),waves=dice(907),flow=dice(8429)
  const duration=out.length/hz
  let rumble=0,current=0,fine=0,soft=0,swell=1,target=1
  for(let i=0;i<out.length;i++){
    const river=noise()-.5,rain=noise()-.5
    rumble+=.018*(river-rumble)
    current+=.116*(river-current)
    soft+=.36*(rain-soft)
    fine+=.76*(rain-fine)
    if(i%12000===0)target=.68+.61*flow()
    swell+=.00012*(target-swell)
    out[i]+=.044*(current-rumble)*swell+.015*(fine-soft)
  }
  for(let t=.013;t<duration;t+=.004+.049*drops()){
    const size=drops()**3
    air(out,dice(sample(t)),t,.012+.029*size,.065,4400+2500*drops(),1710,.009+.018*size,1.13)
    if(size>.91){
      // The short upward bend of a bubble at the water surface.
      const f=770+810*drops()
      partial(out,t+.004,f,.005,.0016,.009,-.24*f,.008)
    }
  }
  for(let t=.19;t<duration;t+=.58+1.47*waves()){
    const lap=dice(sample(t))
    air(out,lap,t,.53+.67*waves(),.31,390,135,.026)
    air(out,lap,t+.17,.28,.25,2020,680,.007)
  }
}
function landing(out,rnd,t,v){
  air(out,rnd,t-.074,.117,.6,640,1600,.062*v)
  partial(out,t,87,.117*v,.003,.064,102,.028)
  partial(out,t+.009,171,.08*v,.003,.044,26)
  air(out,rnd,t,.071,.052,2581,734,.34*v)
  air(out,rnd,t+.031,.18,.09,503,242,.32*v)
  for(let i=0;i<8;i++)air(out,rnd,t+.015+.133*rnd(),.024,.1,3310,1550,.067*v*rnd())
}
function summon(out,rnd,t,end,v){
  const duration=end-t
  if(duration<.035)return
  const start=max(t,end-1.6),length=end-start
  air(out,rnd,start,length,.89,187,2200,.156*v)
  air(out,rnd,start,length,.94,118,470,.27*v)
  for(const f of [146.83,219.72,293.33,441.31,587.33]){
    partial(out,start,f,.016*v,length*.92,.077,-f*.041,length*.41)
  }
  for(let i=0;i<8;i++){
    const u=1-(1-i/8)**1.5
    const f=pitch([62,69,74,77,81,86,89,93][i])
    partial(out,start+u*length,f,.009*v*(.4+u),.031,.126)
    partial(out,start+u*length,f*2.009,.004*v,.014,.077)
  }
}
function scatter(out,rnd,t,block){
  // The tap and its smaller bounce share the same fragment resonance.
  for(let i=0;i<20;i++){
    const delay=.072+.48*rnd(),f=420+rnd()*2210,v=.067*(1-delay)*rnd()
    for(const [when,g] of [[t+delay,v],[t+delay*1.45,v*.42]]){
      partial(out,when,f,g,.0007,block?.055:.023)
      air(out,rnd,when,.024,.05,3220,810,g*3.16)
    }
  }
}
function strike(out,rnd,t,block){
  // Separate the initial snap, the larger cavity and the low rolling tail.
  air(out,rnd,t,.094,.027,3490,432,block?.54:.71)
  air(out,rnd,t+.014,.32,.072,800,136,.54)
  drum(out,rnd,t+.004,block?86:51,block?.147:.226)
  partial(out,t+.031,block?60:36,block?.078:.165,.023,.357,59,.089)
  air(out,rnd,t+.068,1.04,.089,220,97,block?.14:.39)
  if(block){
    chime(out,t+.003,740,.066,.328)
    chime(out,t+.011,997,.039,.21)
    air(out,rnd,t+.015,.43,.18,2206,371,.19,1.1)
  }else{
    chime(out,t+.019,586,.037,.27)
    air(out,rnd,t+.081,.114,.024,1650,364,.38)
    air(out,rnd,t+.109,.62,.17,568,126,.26)
    partial(out,t+.129,86,.066,.022,.29,46,.11)
    partial(out,t+.154,121,.041,.059,.24,-21,.18)
  }
  scatter(out,rnd,t,block)
}
function flight(out,{lift,land,peak,recoil,down}){
  const rnd=dice(829+sample(lift)),duration=land-lift
  const weight=clamp(Math.sqrt(peak/.8))
  if(!recoil){
    partial(out,lift,117,.102*weight,.002,.047,96)
    air(out,rnd,lift,.13,.08,1920,364,.23*weight)
    partial(out,lift,392,.028*weight,duration*.24,duration*.15,-210,duration*.32)
  }
  air(out,rnd,lift,duration,.34,268,1820,.21*weight)
  air(out,rnd,lift+duration*.5,duration*.5,.77,1550,248,.26*weight)
  if(duration<=.074)return
  landing(out,rnd,land,(down?1.85:1.15)*weight)
  if(down){
    partial(out,land,61,.14,.006,.165,65,.04)
    air(out,rnd,land,.48,.18,810,192,.27)
  }
}

// Use a stable scale degree for each external skill. The released tone
// answers high on a shield, low on contact and trails away on a miss.
function spell(out,{skill,fire,contact,result,strength}){
  if(fire===null)return
  let seed=17
  for(const ch of skill??'')seed=(Math.imul(seed,31)+ch.codePointAt(0))>>>0
  const f=pitch([62,65,67,69,72,74,77][seed%7]),v=.04*strength
  partial(out,fire,f,v,.004,.21,f*.69,.056)
  partial(out,fire,2.01*f,v*.6,.012,.13,-f*.22,.07)
  if(contact===null)return
  if(result==='block'){
    chime(out,contact,2*f,v,.54)
    chime(out,contact+.034,3.008*f,v*.62,.35)
  }else if(result==='hit'){
    partial(out,contact,f*.5,v*2,.003,.18,f*1.8,.047)
    partial(out,contact+.034,f*.25,v*1.5,.013,.36,f*.38,.13)
  }else if(result==='miss'){
    partial(out,contact,f*.52,v*.76,.007,.1,f*.49,.072)
  }
}

function action(out,e){
  const {kind,at,d,fire,contact,result,steps}=e
  if(kind==='talk')return
  const rnd=dice(12953+sample(at))
  for(const path of e.flights)flight(out,path)
  if(e.fantasy&&kind==='cast')spell(out,e)
  if(kind==='drive'){
    for(const [i,step] of steps.entries())if(step<d){
      air(out,rnd,at+step-.318,.41,.43,1390,284,.12)
      landing(out,rnd,at+step,i?.97:.8)
    }
    return
  }
  if(kind==='ready'){
    air(out,rnd,at,min(d,.64),.21,750,182,.14)
    return
  }
  if(kind==='evade'&&!e.flights.length){
    const land=contact??fire??at+.52*d
    air(out,rnd,max(at,land-.31),.52,.55,1360,176,.25)
    if(land+.16<at+d)landing(out,rnd,land+.16,.63)
  }
  if(kind==='cast'||kind==='charge'||kind==='brace'){
    const end=fire??at+d
    summon(out,rnd,at,end,kind==='brace'?.59:1)
    if(kind==='charge'&&end<at+d){
      const hold=at+d-end
      air(out,rnd,end-.047,hold+.08,.17,452,177,.148)
      partial(out,end,147,.035,.021,min(.7,hold*.61))
      partial(out,end,296,.019,.031,min(.55,hold*.52))
    }
  }
  if(kind==='cast'&&fire!==null){
    air(out,rnd,fire,.146,.046,3450,580,.4)
    air(out,rnd,fire,.33,.09,470,136,.39)
    partial(out,fire,88,.153,.003,.121,172,.036)
    partial(out,fire,349,.044,.006,.098,610,.079)
    if(contact>fire)air(out,rnd,fire,contact-fire,.48,1780,343,.19,1.27)
  }
  if(contact===null)return
  if(result==='miss'||kind==='evade'){
    air(out,rnd,max(at,contact-.106),.33,.36,2360,225,.23,1.3)
    air(out,rnd,contact,.42,.13,710,116,.19)
  }else if(result==='block'||result==='hit'){
    strike(out,rnd,contact,result==='block')
  }
}

// Damped four-delay feedback network. The direct onset remains on the exact
// sample. Reflections overlap following shots and are never restarted at a cut.
function hall(out){
  const a=new Float32Array(1097),b=new Float32Array(1361),c=new Float32Array(1657),d=new Float32Array(1877)
  let x=0,y=0,z=0,w=0,dc=0
  for(let i=0;i<out.length;i++){
    const j=i%a.length,k=i%b.length,l=i%c.length,m=i%d.length
    x+=.48*(a[j]-x);y+=.46*(b[k]-y);z+=.52*(c[l]-z);w+=.45*(d[m]-w)
    const v=out[i],u=v*.15
    a[j]=u+.37*(x+y+z+w)
    b[k]=u+.37*(x-y+z-w)
    c[l]=-u+.37*(x+y-z-w)
    d[m]=u+.37*(x-y-z+w)
    const wet=v+.61*(x+y-z-w)
    dc+=.006*(wet-dc)
    const level=wet-dc,over=Math.abs(level)-.54
    out[i]=(over>0?Math.sign(level)*(.54+.23*over/(.23+over)):level)*
      smooth(i/(hz*.023))*smooth((out.length-i-1)/(hz*.25))
  }
}

export function score(take,{music=true,effects=true}={}){
  const length=sample(take.frames/take.fps)
  if(!(length>0&&length<=hz*240))throw Error('作品时长不合法')
  const out=new Float32Array(length)
  if(!music&&!effects)return out
  const events=accents(take)
  if(music)orchestra(out,events,take.genre==='fantasy')
  if(effects){
    if(take.weather==='rain')riverRain(out)
    else wind(out)
    for(const e of events)action(out,e)
  }
  hall(out)
  return out
}
