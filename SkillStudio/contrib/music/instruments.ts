import type {Instrument} from './types.js'

const tau = 2*Math.PI
export function random(seed:number) {
  let x=seed|0 || 17
  return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296}
}
const size = 2048
const tables = new Map<string,Float32Array>()
const clamp = (x:number)=>Math.min(1,Math.max(0,x))
const ease = (x:number)=>{const a=clamp(x);return a*a*(3-2*a)}
const bump = (x:number,center:number,width:number)=>Math.exp(-(((x-center)/width)**2))

// 管口、号口和弓弦的频谱包络。有听感差别的弱奏与强奏分别制表，按气压或弓压交叉淡化。
function table(inst:Instrument,f:number,sr:number,bright:boolean){
  const high=Math.min(sr*.45,10500)
  const key=[inst,f,high,bright].join('/')
  const old=tables.get(key)
  if(old)return old
  const a=new Float32Array(size+1)
  for(let i=1;i*f<high && i<=44;i++){
    const hz=i*f
    let weight=0
    if(inst==='flute'){
      weight=([0,.91,.37,.19,.065,.058,.028,.019,.007][i]??0)*(bright||i===1?1:.38)
    }else if(inst==='horn'){
      weight=(.63+1.22*bump(hz,520,320)+.42*bump(hz,1280,600))*Math.exp(-hz/(bright?2650:960))/i**.87
    }else if(inst==='analog'){
      weight=(i%2?1:.51)*Math.exp(-hz/(bright?4800:920))/i**.95
    }else if(inst==='electric'){
      weight=(.57+.83*bump(hz,825,525)+.68*bump(hz,2180,760))
        *Math.sin(i*.88)*Math.exp(-hz/(bright?4300:1700))/i**.69
    }else{
      weight=(.61+.88*bump(hz,470,165)+.5*bump(hz,1100,500)+.79*bump(hz,2600,760))
        *Math.exp(-hz/(bright?5600:1920))/i**.91
    }
    const phase=(inst==='strings'?.39:.12)*i*i
    if(weight) for(let j=0;j<size;j++)a[j]+=weight*Math.sin(tau*j*i/size+phase)
  }
  a[size]=a[0]
  if(tables.size>600)tables.clear()
  tables.set(key,a)
  return a
}
function read(a:Float32Array,p:number){
  const i=p|0
  return a[i]+(p-i)*(a[i+1]-a[i])
}
function sustain(inst:Instrument,f:number,gate:number,v:number,sr:number,rnd:()=>number){
  const strings=inst==='strings',flute=inst==='flute'
  const attack=Math.min(gate*.52,(strings?.35:flute?.092:.15)*(.77+rnd()*.33))
  const release=strings?.39:flute?.15:.25
  const a=new Float32Array(Math.ceil((gate+release)*sr))
  const dim=table(inst,f,sr,false), full=table(inst,f,sr,true)
  const count=strings?5:flute?1:2
  for(let k=0;k<count;k++){
    const detune=(k-(count-1)/2)*(strings?.0036:.003)+.0017*(rnd()-.5)
    const step=f*size/sr*(1+detune),speed=tau*(4.6+rnd()*1.26),phase=tau*rnd()
    const flutter=flute?.005:strings?.0042:.0021
    let theta=rnd()*size,wind=0,breath=0
    const pole=1-Math.exp(-tau*(flute?4800:2900)/sr)
    // 慢速表情按不超过 1 ms 更新，块内逐样本插值，振荡器和气声始终按采样率运行。
    const stride=Math.max(1,Math.floor(sr/1000))
    let env=0,edge=0,hiss=0,delta=step*.986
    for(let base=0;base<a.length;base+=stride){
      const end=Math.min(a.length,base+stride)
      const t=end/sr, u=Math.min(1,t/gate)
      const vib=Math.sin(t*speed+phase+.56*u)*ease(t*3.3)
      const pressure=(.78+.22*Math.sin(3.14*u)+.036*vib)*(1-.12*u*u)
      const scoop=1-ease(t/(flute?.084:.15))
      const n=end-base
      const dd=(step*(1+flutter*vib-.014*scoop+.0016*Math.sin(4*t+phase))-delta)/n
      const de=(ease(t/attack)*(1-ease((t-gate)/release))*pressure-env)/n
      const db=(v*v*pressure-edge)/n
      const dh=((flute?.082:strings?.065:.033)*(1+1.83*scoop)-hiss)/n
      for(let i=base;i<end;i++){
        theta+=delta
        if(theta>=size)theta-=size
        const y=read(dim,theta)
        wind+=pole*(2*rnd()-1-wind)
        breath+=pole*.29*(wind-breath)
        a[i]+=env*(y+(read(full,theta)-y)*edge+(wind-breath)*hiss)
        env+=de;edge+=db;hiss+=dh;delta+=dd
      }
    }
  }
  const gain=(strings?.099:flute?.168:.126)*v/Math.sqrt(count)
  for(let i=0;i<a.length;i++)a[i]*=gain
  return a
}

// 以二阶递推逐个叠加衰减模态，琴弦各分音单独衰减。鼓皮使用非整数频率比和较快的阻尼。
function ringing(inst:Instrument,m:number,f:number,gate:number,v:number,sr:number,rnd:()=>number){
  const drum=inst==='skin',bass=inst==='finger',felt=inst==='felt',shake=drum&&m>=60
  const base=drum?(m<40?59:m<48?108:213)*(.973+.056*rnd()):f
  const attack=shake?.042:drum?.0025:bass?.009:felt?.008:.004
  const release=drum?.13:bass?.16:felt?.5:.73
  const span=drum?Math.min(shake?.135:m<40?.8:.51,gate):gate
  const a=new Float32Array(Math.ceil((span+release)*sr))
  const levels=drum?[1,.51,.48,.23,.15,.13,.07,.049]
    :bass?[1,.58,.29,.17,.12,.09,.043,.03,.025,.018,.015,.012]
    :felt?[1,.58,.38,.15,.21,.08,.09,.04,.05,.018,.023,.016]
    :[1,.48,.25,.11,.14,.084,.085,.051,.029,.027,.018,.022,.014]
  if(!shake)for(let h=0;h<levels.length+(drum||bass?0:3);h++){
    const doubled=h>=levels.length
    const k=doubled?h-levels.length:h, harmonic=k+1
    const ratio=drum?[1,1.576,2.09,2.58,3.48,4.67,6.91,9.37][k]
      :harmonic*Math.sqrt(1+(felt?.00031:.000117)*harmonic*harmonic)*(doubled?1.0023:1)
    const w=tau*base*ratio/sr
    if(w>Math.PI*.91)continue
    const decay=drum?(m<40?5.8:m<48?9:14)+k*3.7
      :(bass?1.26:felt?1.58:1.69)*(.68+base/720)*(1+k*(bass?.53:.27))
    const amp=levels[k]*(doubled?.29:1)*(k?.28+.86*v:1)*(.94+.12*rnd())
    const phase=(doubled?.7:.17)*rnd()+.24*k
    const r=Math.exp(-decay/sr),b=2*r*Math.cos(w),c=r*r
    let y=amp*Math.sin(phase),x=amp*Math.sin(phase-w)/r
    for(let i=0,end=Math.min(a.length,8*sr/decay);i<end;i++){
      a[i]+=y
      const z=b*y-c*x;x=y;y=z
    }
  }
  const gain=shake?.048:drum?(m<40?.297:m<48?.25:.15):bass?.212:felt?.202:.195
  const pole=1-Math.exp(-tau*(shake?9300:drum?3200:felt?1350:4400)/sr)
  const noiseDecay=Math.exp(-(drum?44:86)/sr)
  let low=0,air=0,hit=drum?.76:felt?.24:.29,thump=0,brush=0
  const bend=Math.exp(-68/sr)
  let drift=1
  for(let i=0;i<a.length;i++){
    const t=i/sr
    low+=pole*(rnd()*2-1-low)
    air+=pole*(shake?.62:.19)*(low-air)
    const env=ease(t/attack)*(1-ease((t-span)/release))
    let y=a[i]
    if(drum&&!shake){
      thump+=tau*base/sr*(1+1.77*drift)
      y+=.68*Math.sin(thump)*Math.sqrt(drift)
      drift*=bend
    }
    brush+=pole*(low-air-brush)
    const noise=shake?brush*2.45:(low-air)*hit
    a[i]=gain*v*env*(y+noise)
    hit*=noiseDecay
  }
  return a
}

// 双弦拾音与软削顶后的箱体，或失谐脉冲对与随触键衰减的亮度包络。
function amplified(inst:'electric'|'analog',f:number,gate:number,v:number,sr:number,rnd:()=>number){
  const guitar=inst==='electric',tail=guitar?.135:.225
  const a=new Float32Array(Math.ceil((gate+tail)*sr))
  const open=table(inst,f,sr,true),closed=table(inst,f,sr,false)
  const drift=guitar?.0021:.0068,step=f*size/sr
  const loss=Math.exp(-(guitar?1.66:1.09)/sr),fall=Math.exp(-(guitar?9:6)/sr)
  const pole=1-Math.exp(-tau*3200/sr),hp=1-Math.exp(-tau*75/sr)
  let p=0,q=size*rnd(),tone=1,body=1,cone=0,dc=0
  for(let i=0;i<a.length;i++){
    const t=i/sr,brightness=tone*(.55+.45*v)
    const bend=guitar?.014*tone*Math.cos(t*30):0
    p+=step*(1-drift+bend);q+=step*(1+drift+bend)
    if(p>=size)p-=size
    if(q>=size)q-=size
    const d=read(closed,p)+.61*read(closed,q)
    const raw=d+brightness*(read(open,p)+.61*read(open,q)-d)
    const voiced=guitar?Math.tanh((1.82+v)*body*raw):raw*.72
    cone+=pole*(voiced-cone);dc+=hp*(cone-dc)
    const env=ease(t/(guitar?.004:.012))*(1-ease((t-gate)/tail))
    a[i]=(cone-dc)*(guitar?.175:.167)*v*env*(.26+.74*body)
    tone*=fall;body*=loss
  }
  return a
}

export function play(inst:Instrument,midi:number,seconds:number,v:number,sr:number,rnd:()=>number){
  const f=440*2**((midi-69)/12)
  if(inst==='electric'||inst==='analog')return amplified(inst,f,seconds,v,sr,rnd)
  return inst==='flute'||inst==='strings'||inst==='horn'
    ?sustain(inst,f,seconds,v,sr,rnd):ringing(inst,midi,f,seconds,v,sr,rnd)
}
