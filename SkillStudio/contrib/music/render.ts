import {musicSchema,beatSeconds,parts,type MusicRecipe,type MusicEvent,type Stereo,type Part} from './types.js'
import {play,random} from './instruments.js'

const smooth=(x:number)=>x<=0?0:x>=1?1:x*x*(3-2*x)
const controlHz=500
// 所有事件按绝对秒处理。叠招取各包络的最大幅度，避免多目标反复压低电平。
function gestures(events:readonly MusicEvent[],duration:number,beat:number){
  const lane=()=>new Float32Array(Math.ceil(duration*controlHz)+2)
  const charge=lane(), space=lane(), miss=lane(), answer=lane(), release=lane()
  function write(a:Float32Array,from:number,top:number,through:number,to:number,level=1){
    for(let i=Math.max(0,Math.floor(from*controlHz));i<Math.min(a.length,to*controlHz);i++){
      const t=i/controlHz
      const w=t<top?smooth((t-from)/(top-from)):t>through?smooth((to-t)/(to-through)):1
      a[i]=Math.max(a[i],level*w)
    }
  }
  for(const e of events){
    if(typeof e.kind!=='string'||!Number.isFinite(e.time)||!Number.isFinite(e.duration)||e.duration<0||!Number.isFinite(e.seed))
      throw RangeError('音乐事件无效')
    const t=e.time,d=e.duration
    if(t>duration+.12)continue
    switch(e.kind.toLowerCase()){
      case 'gather': case 'windup': case 'charge': {
        const end=t+Math.max(d,.18)
        write(charge,t,t+.8*(end-t),end,end+.18)
        break
      }
      case 'cast': case 'release': case 'launch':
        write(space,t-.074,t-.006,t+.084,t+.34,.87)
        write(release,t-.074,t-.006,t+.084,t+.34)
        break
      case 'contact': case 'impact': case 'hit': {
        write(space,t-.056,t-.003,t+.103,t+.38)
        // 接触的瞬态让给音效，下一处八分音符网格才引入回答。
        const at=Math.ceil((t+.16)*2/beat)*beat/2
        write(answer,at-.085,at+.09,at+beat,at+beat*2.2,.82+.18*random(e.seed)())
        break
      }
      case 'miss': case 'whiff':
        write(miss,t-.067,t+.05,t+Math.max(.45*beat,Math.min(d,beat*2)),t+2.92*beat)
        break
    }
  }
  return {charge,space,miss,answer,release}
}
function envelope(p:Part,g:ReturnType<typeof gestures>,r:MusicRecipe){
  const amount=r.response
  const a=new Float32Array(g.charge.length)
  const [rise,duck,drop,reply]={
    lead:[-.27,.72,.8,.05],pluck:[.16,.75,.87,.14],bow:[.54,.36,.18,.24],
    bass:[.03,.5,.45,.16],drum:[.28,.91,1,.26],answer:[3.55,.81,1,5.8]
  }[p]
  for(let i=0;i<a.length;i++){
    const lift=(1+amount*(rise*g.charge[i]+reply*g.answer[i]))
    a[i]=Math.max(0,Math.min(lift,p==='answer'?6.8:1.6))*(1-amount*duck*g.space[i])*(1-amount*drop*g.miss[i])*(p==='answer'?.19:1)
  }
  // 局部事件编辑是相对于已有演奏的倍数，命中只改后续应答，不覆盖接触瞬态的让位。
  for(const phase of ['charge','release','contact','miss'] as const){
    const gain=r.eventMix?.[phase]?.[p]
    if(gain===undefined)continue
    const weight=phase==='contact'?g.answer:g[phase]
    for(let i=0;i<a.length;i++)a[i]*=1+amount*(gain-1)*weight[i]
  }
  return a
}

// 四条错长延时线，用正交矩阵交换反馈。先削弱送入的低频，以免鼓和低音的余响挤成一团。
function room(l:Float32Array,r:Float32Array,sr:number,wet:number){
  if(!wet)return
  const delay=(ms:number)=>new Float32Array(Math.round(ms*sr/1000)|1)
  const a=delay(37.31),b=delay(46.79),c=delay(58.19),d=delay(67.73)
  const damp=1-Math.exp(-2*Math.PI*4100/sr), pole=1-Math.exp(-2*Math.PI*235/sr)
  const feedback=.345+.068*wet
  let u=0,v=0,w=0,x=0,lo=0,ro=0
  for(let i=0;i<l.length;i++){
    lo+=pole*(l[i]-lo);ro+=pole*(r[i]-ro)
    const left=l[i]-lo,right=r[i]-ro
    const j=i%a.length,k=i%b.length,q=i%c.length,z=i%d.length
    u+=damp*(a[j]-u);v+=damp*(b[k]-v);w+=damp*(c[q]-w);x+=damp*(d[z]-x)
    a[j]=left+feedback*(u+v+w+x)
    b[k]=right+feedback*(u-v+w-x)
    c[q]=-right+feedback*(u+v-w-x)
    d[z]=left+feedback*(u-v-w+x)
    l[i]+=wet*.36*(u+w+x)
    r[i]+=wet*.36*(v-x-w)
  }
}

function seedOf(seed:number,section:string,part:Part,index:number){
  let h=seed
  for(const c of section+'/'+part+'/'+index)h=Math.imul(h^c.charCodeAt(0),16777619)
  return h
}
function scatter(r:MusicRecipe,p:Part,l:Float32Array,right:Float32Array,sr:number,pre:number){
  const beat=beatSeconds(r), bar=beat*r.beatsPerBar, layer=r.layers[p]
  const start=r.loop.startBar*bar, end=r.loop.endBar*bar, period=end-start
  let at=0
  for(const s of r.sections){
    const gain=layer.gain*s.mix[p]*s.gain
    if(gain>0)for(const [i,[pos,m,len,velocity]] of s.notes[p].entries()){
      const t=at+pos*beat
      if(t>=end-1e-8||!velocity)continue
      const rnd=random(seedOf(r.seed,s.id,p,i))
      // 抽稀只去掉轻的装饰音。保留主线、低音与持续声部。
      if(p!=='lead'&&p!=='bass'&&p!=='bow'&&velocity<.69&&rnd()>s.density)continue
      const offset=(rnd()-.5)*r.humanize*(p==='drum'?.022:.042)
      const delay=start===0?t+offset:Math.max(0,t+offset)
      const seconds=len*beat*(1+(rnd()-.5)*.08*r.humanize)
      const v=velocity*(1+(rnd()-.5)*.14*r.humanize)
      const pan=Math.min(1,Math.max(-1,layer.pan+(rnd()-.5)*(p==='bass'?0:.18)))
      const gl=gain*Math.sqrt(.5-.5*pan),gr=gain*Math.sqrt(.5+.5*pan)
      const first=start===0?Math.ceil((-pre/sr-seconds-1-delay)/period):0
      let sound:Float32Array|undefined
      for(let k=first;;k++){
        const j=pre+Math.round((delay+k*period)*sr)
        if(j>=l.length||k>0&&t<start-1e-8)break
        sound??=play(layer.instrument,m,seconds,v,sr,rnd)
        const limit=Math.min(sound.length,l.length-j)
        for(let h=Math.max(0,-j);h<limit;h++){
          const y=sound[h]
          l[j+h]+=gl*y
          right[j+h]+=gr*y
        }
      }
    }
    at+=bar*s.bars
  }
}
const limit=(x:number)=>Math.abs(x)<.7?x:Math.sign(x)*(.7+.24*Math.tanh((Math.abs(x)-.7)/.24))

/** 预渲染固定时间轴，左右等长。完整循环预先计算上一轮的尾音与空间，不在接缝拉低音量。 */
export function renderMusic(recipe:MusicRecipe,events:readonly MusicEvent[],duration:number,sampleRate:number):Stereo{
  const sr=sampleRate,n=Math.round(duration*sr)
  if(!Number.isInteger(sr)||sr<8000||sr>192000||!Number.isSafeInteger(n)||duration<0||n>32_000_000)
    throw RangeError('请输入 8000 到 192000 Hz 与非负秒数，单次每声道上限 3200 万采样')
  const r=musicSchema.parse(recipe)
  if(!n||!r.master)return {left:new Float32Array(n),right:new Float32Array(n)}
  const pre=r.loop.startBar===0?Math.round(3.8*sr):0
  const l=new Float32Array(n+pre),right=new Float32Array(n+pre)
  const a=new Float32Array(l.length),b=new Float32Array(l.length)
  const automation=gestures(events,duration,beatSeconds(r))
  for(const p of parts){
    if(!r.layers[p].gain)continue
    a.fill(0);b.fill(0)
    scatter(r,p,a,b,sr,pre)
    const curve=envelope(p,automation,r)
    for(let i=0;i<l.length;i++){
      const t=Math.max(0,(i-pre)*controlHz/sr),j=Math.floor(t)
      const g=curve[j]+(curve[j+1]-curve[j])*(t-j)
      l[i]+=g*a[i]
      right[i]+=g*b[i]
    }
  }
  room(l,right,sr,r.room)
  for(let i=pre;i<l.length;i++){
    l[i]=limit(l[i]*r.master)
    right[i]=limit(right[i]*r.master)
  }
  return pre?{left:l.slice(pre),right:right.slice(pre)}:{left:l,right}
}
