import {sfxKind,validateSfx,type SfxEvent,type SfxKind,type SfxParams,type SfxRecipe} from './recipe.js'

const tau=2*Math.PI
// 16k 点线性插值，在多模态和碎片层共用。相位用弧度表示。
const sine=Float32Array.from({length:16385},(_,i)=>Math.sin(tau*i/16384))
function sin(radians:number){
  const x=radians*(16384/tau),i=Math.floor(x),j=i&16383
  return sine[j]+(x-i)*(sine[j+1]-sine[j])
}
const clamp=(v:number,l=0,h=1)=>Math.max(l,Math.min(v,h))
const smooth=(x:number)=>{x=clamp(x);return x*x*(3-2*x)}
const defaultSpan:Record<SfxKind,number>={
  charge:.8,release:.52,flight:.6,contact:.78,miss:.46,shatter:.84,shield:.97,dash:.33,step:.28,field:1.4
}
// 主模态频率、模态频率比、相对余振时长、共鸣量、摩擦量
const surfaces:Record<SfxParams['material'],[number,number[],number,number,number]>={
  glass:[771,[1,1.009,2.31,3.64,4.27],1.25,.77,.77],
  metal:[341,[1,1.47,2.19,2.73,4.48,6.27],1.32,.89,.92],
  stone:[218,[1,1.23,1.78,2.53,4.75],.34,.83,1.42],
  wood:[325,[1,1.92,2.83,5.21],.42,1.08,.95],
  wind:[302,[1,1.019,1.5,2.02],.77,.23,1.84],
  water:[485,[1,2.01,2.98],.63,.68,1.12],
  pulse:[135,[1,1.012,1.5,2.01,2.99],.94,1.18,.86],
  cloth:[273,[1,1.4,2.17],.21,.32,1.56]
}

function voice(p:SfxParams,k:SfxKind,seed:number,rate:number,n:number){
  const y=new Float32Array(n)
  if(p.gainDb<=-80)return y
  const d=n/rate
  const [root,ratios,damping,tone,friction]=surfaces[p.material]
  const bright=.55+.95*p.brightness
  const force=p.strength,weight=p.tension
  const attack=p.attackMs*.001, tail=p.tailMs*.001
  let state=(p.variation===0?0:seed|0)^0x47312829
  function random(){
    state=(state+0x9e3779b9)|0
    let s=Math.imul(state^(state>>>16),0x21f0aaad)
    s=Math.imul(s^(s>>>15),0x735a2d97)
    return ((s^(s>>>15))>>>0)/4294967296
  }
  const jitter=(x:number)=>1+(2*random()-1)*x*(.25+.75*p.variation)
  const tuning=2**(p.pitch/12)*jitter(.057)
  const f=root*tuning
  // 出手、碎裂等短促事件按自身节奏完成。过长的宿主缓冲区只容纳余音与静默。
  const span=Math.min(d,defaultSpan[k]*1.24)
  // 短时摩擦或持续气流。扫过的窄频带按带宽补偿音量，避免扫向高频时突然刺耳。
  function air(t:number,len:number,lo:number,hi:number,peak:number,amp:number,q=.9){
    const at=Math.round(t*rate),l=Math.max(1,Math.round(len*rate))
    const mult=bright*jitter(.12)*Math.sqrt(tuning)
    const rise=clamp(peak,.001,.999),drift=jitter(.3)*tau*7
    // 噪声的消耗量取决于采样率，不能改变稍后的音高、落点和碎片序列。
    const next=state
    state=Math.imul(state^(state>>>16),0x45d9f3b)
    let a=0,b=0,c=0,g=0,x1=0,x2=0,y1=0,y2=0
    for(let j=0;j<l&&at+j<n;j++){
      const u=j/l
      if(!(j%16)){
        const w=tau*clamp(lo*(hi/lo)**u*mult,60,.37*rate)/rate
        const alpha=Math.sin(w)/(2*q)
        a=alpha/(1+alpha);b=2*Math.cos(w)/(1+alpha);c=(alpha-1)/(alpha+1)
        g=Math.sqrt(3/a)*amp*Math.sqrt(friction)*(.22+1.5*p.air)
      }
      const x=random()*2-1,z=a*(x-x2)+b*y1+c*y2
      x2=x1;x1=x;y2=y1;y1=z
      const env=u<rise?smooth(u/rise):smooth((1-u)/(1-rise))**2
      y[at+j]+=z*g*env*(.88+.12*sin(drift*j/rate))
    }
    state=next
  }
  // 衰减振动，滑音由独立时间常数控制。高模态在接近奈奎斯特频率前淡出。
  function mode(t:number,hz:number,len:number,amp:number,bend=0,sweep=.025,rise=.001){
    const at=Math.round(t*rate),limit=Math.min(n-at,Math.ceil(len*rate*1.35))
    const gain=amp*smooth((rate*.46-hz*(1+Math.max(0,bend)))/(.1*rate))
    if(!gain)return
    let phase=0,env=gain
    const damping=Math.exp(-5/(len*rate)),glide=Math.exp(-1/(sweep*rate))
    for(let j=0;j<limit;j++){
      phase+=tau*hz*(1+bend)/rate
      y[at+j]+=sin(phase)*env*smooth(j/(rate*rise))
      env*=damping;bend*=glide
    }
  }
  function ring(t:number,ratio:number,amp:number,len=1,rise=.001){
    ratios.forEach((r,i)=>{
      const gain=bright**Math.min(1,i)/(1+i*.69)
      const hz=f*ratio*r*jitter(.003)
      mode(t+.0006*i,hz,Math.max(.018,tail*damping*len/(1+.17*i)),
        amp*gain*tone*p.resonance/(1+(hz/2700)**2),p.material==='water'?-.37:.012,.018,rise)
    })
  }
  // 持续的泛音群有共同的滑音轮廓，各自有轻微的慢拍和起伏。
  function swell(start:number,len:number,hz:number,end:number,gain:number,peak:number,tempo:number){
    const at=Math.round(start*rate),l=Math.round(len*rate)
    const motion=jitter(.26)*tempo*tau,offset=random()*tau
    const level=gain*p.resonance*Math.sqrt(tone)*smooth((rate*.45-Math.max(hz,end))/(.12*rate))
    let phase=0
    for(let j=0;j<l&&at+j<n;j++){
      const u=j/l,t=j/rate
      phase+=tau*(hz+(end-hz)*smooth(u))*(1+.005*sin(offset+t*motion+Math.PI/2))/rate
      const env=smooth(u/peak)*smooth((1-u)/(1-peak))
      y[at+j]+=level*env*sin(phase+.36*sin(phase*1.48))*(.68+.32*sin(t*motion+offset))
    }
  }
  function thud(t:number,amp:number,len:number,base:number){
    const hz=base*tuning**.48*jitter(.075)
    mode(t,hz,len,amp*(.41+.7*force),1.18,.024,.002)
    mode(t+.001,hz*1.93,len*.63,amp*.37,.75,.015,.002)
    air(t,len*.72,360,105,.048,.16*amp,1.5)
  }
  function crack(t:number,amp:number){
    air(t,.038,3240,910,.048,.125*amp*p.transient,1.5)
    air(t,.069,1230,430,.051,.125*amp*p.transient)
  }
  function scatter(t:number,span:number,count:number,amp:number){
    for(let i=0;i<count;i++){
      const u=(i+random())/count,at=t+span*u**2.05
      const gain=amp*(1-u*.72)*jitter(.77)
      const center=clamp(f*(1.32+random()*2.81),460,3880)
      const life=(.015+.15*random()**3)*(.35+tail)*damping
      air(at,.005+.014*random(),center*1.32,center*.71,.106,gain*.48,1.9+random()*5)
      mode(at,center,life,gain*p.resonance*tone,.04,.006,.0004)
      mode(at+.0005,center*1.74,life*.79,gain*.49*p.resonance*tone,.022,.004,.0004)
    }
  }
  switch(k){
    case 'charge':
      air(0,d,135,1490-750*weight,.84,.041,2.3)
      air(.08*d,.91*d,119,342,.77,.05)
      for(let i=0;i<3;i++){
        const r=[.5,.75,1.01][i]
        swell(d*i*.113,d*(1-i*.113),f*r*(.68+.17*weight),f*r,.119/(1+.6*i),.79,3.1+2*weight)
      }
      swell(0,d,65*tuning,112*tuning,weight*.24,.83,5.6)
      for(let i=0;i<4;i++){
        const t=d*(.04+.27*i-.019*i*i)
        thud(t,.089*weight**2*(1+i*.28),Math.min(.36,d*.34),69)
        ring(t,[.75,1,1.5,2][i],.12*(1-weight),1.36,.026)
        air(t,d*.24,340,1520,.61,.015*(1-weight),3.1)
      }
      break
    case 'release':
      air(0,.67*span,2140,142,.072,.076,1.7)
      air(.018,.63*span,535,117,.14,.058)
      thud(.004,.135+.17*weight,.24,82);crack(0,.53)
      ring(.008,1,.24);ring(.058,1.5,.133,.86,.018)
      swell(0,span*.48,f*1.23,f*.55,.102,.21,8)
      scatter(.012,Math.min(.32,d*.7),13,.033)
      break
    case 'flight':
      air(0,d,784,435,.38,.021,3.4)
      air(.08*d,.92*d,360,200,.47,.021)
      swell(0,d,f*.81,f*.51,.079,.43,10)
      swell(.1*d,d*.89,f*1.22,f*.76,.042,.52,8)
      for(let t=.009;t<d*.84;t+=.109){
        const u=t/d
        const level=.025*(1-u*.75)
        air(t,.089,1280,513,.37,level,4.4)
        ring(t,.98-.23*u,level*2,.37,.011)
      }
      scatter(.04*d,.86*d,Math.min(320,10+Math.floor(19*d)),.032)
      break
    case 'contact':
      crack(0,1.44);thud(.002,.36,.4,63)
      air(.002,.24,698,122,.082,.071,1.6)
      ring(.003,.75,.269);ring(.021,1.125,.15,.88)
      ring(.064,1.5,.094,1.18,.022)
      scatter(.008,Math.min(.32,d*.67),27,.081)
      break
    case 'miss':
      air(0,span,2160,89,.21,.063,3.7)
      air(.11*span,.88*span,764,208,.18,.043,1.3)
      swell(0,span*.72,f*.91,f*.31,.037,.25,6)
      break
    case 'shatter':
      crack(0,1.19);ring(0,.96,.14,.28)
      thud(.003,.14,.19,107)
      air(0,span*.41,1860,831,.08,.048,1.7)
      scatter(.006,span*.69,65,.069)
      for(let i=0;i<5;i++)scatter(span*(.17+.13*i)*jitter(.09),span*.072,7,.068/(1+.33*i))
      break
    case 'shield':
      ring(.006,.5,.23,1.4);ring(.026,.75,.21,1.34);ring(.062,1,.16,1.5)
      thud(0,.18,.31,71);air(0,d*.6,370,1440,.32,.029,1.8)
      swell(.02,d*.88,f*.23,f*.25,.13,.34,2.5)
      swell(.036,d*.94,f*.473,f*.5,.097,.31,2.7)
      break
    case 'dash':
      thud(0,.23,.128,91);air(0,d*.49,265,1650,.4,.08)
      air(d*.28,d*.72,1350,162,.21,.095)
      thud(d*.7,.12,.127,73)
      break
    case 'step':
      thud(0,.186,.119,86);crack(0,.48)
      thud(.076,.146,.122,97);air(.03,.16,1540,510,.41,.026);ring(.008,.47,.14,.12)
      scatter(.011,.16,16,.039)
      break
    case 'field':
      air(0,d,240,490,.31,.026,2.1)
      for(let i=0;i<3;i++){
        const hz=f*[.25,.376,.56][i]
        swell(0,d,hz*.99,hz,.098/(1+.44*i),.42,1.9+i*.15)
      }
      for(let i=0;i<Math.ceil(d/.36);i++)
        ring(i*.36,[.5,.75,1.125,.75][i%4],.124,1.75,.034)
      break
  }
  if(p.space>0&&tail>0&&k!=='step')diffuse(y,rate,tail,p.space)
  const gain=(.37+.91*force)*10**(p.gainDb/20)/Math.sqrt(1+.26*p.distanceM)
  const cutoff=(2800+7000*p.brightness)/(1+.105*p.distanceM)
  const lp=1-Math.exp(-tau*cutoff/rate),hp=1-Math.exp(-tau*32/rate)
  const short=k==='contact'||k==='release'||k==='shatter'||k==='step'||k==='miss'
  // 持续声给收势留出时间。编辑余振时只调整这段释放包络，事件长度仍由宿主决定。
  const release=(k==='field'||k==='flight'||k==='shield')?Math.min(n*.44,rate*.46):0
  const decay=release*Math.min(1,tail/.75)
  const end=short?Math.min(n,(.075+tail*1.31)*rate):n-release+decay
  const fadeOut=Math.min(end*.33,Math.max(rate*.068,decay*.82))
  let low=0,dc=0
  for(let i=0;i<end;i++){
    low+=lp*(y[i]-low);dc+=hp*(low-dc)
    const fade=smooth(i/Math.max(1,Math.min(attack*rate,end*.7)))*smooth((end-1-i)/fadeOut)
    y[i]=.72*Math.tanh((low-dc)*gain/.72)*fade
  }
  if(end<n)y.fill(0,Math.ceil(end))
  return y
}

// 四条不同长度的反射路径，经正交混合再衰减回送。高频比低频消失得更早。
function diffuse(y:Float32Array,rate:number,tail:number,space:number){
  const [a,b,c,d]=[.0171,.0233,.0317,.0411].map(t=>new Float32Array(Math.round(rate*t)))
  const decay=Math.exp(-.149/Math.max(tail,.01)),lp=1-Math.exp(-tau*3500/rate)
  let l=0,m=0,n=0,o=0
  for(let i=0;i<y.length;i++){
    const ai=i%a.length,bi=i%b.length,ci=i%c.length,di=i%d.length
    l+=lp*(a[ai]-l);m+=lp*(b[bi]-m);n+=lp*(c[ci]-n);o+=lp*(d[di]-o)
    const x=y[i]*.5,fb=decay*.5
    a[ai]=x+fb*(l+m+n+o)
    b[bi]=x+fb*(l-m+n-o)
    c[ci]=x+fb*(l+m-n-o)
    d[di]=x+fb*(l-m-n+o)
    y[i]+=space*decay*(l-m-n-o)*.58
  }
}

/** time 只用来定位作品中的编辑范围，返回的第 0 个样本就是事件起点。 */
export function renderSfx(recipe:SfxRecipe,event:SfxEvent,sampleRate:number):Float32Array{
  validateSfx(recipe)
  const kind=sfxKind(event.kind)
  if(!Number.isInteger(sampleRate)||sampleRate<8000||sampleRate>192000)throw RangeError('采样率应在 8000～192000 Hz')
  if(![event.duration,event.time,event.seed].every(Number.isFinite)||event.duration<0||event.duration>120)
    throw RangeError('事件需要有效的时刻、种子和 0～120 秒的时长')
  const params={...recipe,...recipe.events[kind]}
  const span=defaultSpan[kind]+Math.max(0,params.tailMs-460)/1000
  const n=Math.max(1,Math.round((event.duration||span)*sampleRate))
  const draw=(p:SfxParams)=>voice(p,kind,event.seed,sampleRate,n)
  const data=draw(params)
  for(const w of recipe.windows){
    if(w.kind&&w.kind!==kind)continue
    const origin=w.relative?0:event.time
    const a=Math.round((w.start-origin)*sampleRate),b=Math.round((w.end-origin)*sampleRate)
    if(a>=n||b<=0||a>=b)continue
    const edit=draw({...params,...w.patch})
    for(let i=Math.max(0,a);i<Math.min(n,b);i++){
      const mix=smooth(Math.min(i-a,b-i)/Math.min(.005*sampleRate,(b-a)/3))
      data[i]+=(edit[i]-data[i])*mix
    }
  }
  return data
}
