import {mixTimeline,planMix,wav,type MixOptions,type MixSettings,type Stereo} from './index.js'
import {timelineBuffer,transport} from './transport.js'

const byId=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const input=(id:string)=>byId<HTMLInputElement>(id)
const button=(id:string)=>byId<HTMLButtonElement>(id)
const rate=48000
const data=JSON.parse(byId('takes').textContent!)
const samples=(s:string)=>new Float32Array(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer)
const select=byId<HTMLSelectElement>('take'),solo=byId<HTMLSelectElement>('solo'),seek=input('seek')
const canvas=byId<HTMLCanvasElement>('wave')
const names:Record<string,string>={release:'出手',contact:'命中',miss:'空挥'}
const labels:Record<string,string>={...names,music:'音乐',master:'总线',sfx:'音效',flight:'飞行',
  charge:'蓄力',shield:'护盾',step:'脚步',dash:'位移',shatter:'碎裂',field:'法阵'}
const ctx2d=canvas.getContext('2d')!
let ctx:AudioContext|undefined,bus:ReturnType<typeof transport>|undefined
let current:MixOptions,pcm:Stereo,accepted:MixSettings=data.base,draft:MixSettings|undefined,comparing=false
let generation=0

function draw(){
  const n=pcm.left.length,w=canvas.width,h=canvas.height
  ctx2d.clearRect(0,0,w,h)
  ctx2d.fillStyle='#86dac1'
  for(let x=0;x<w;x++){
    let top=0
    for(let j=Math.floor(n*x/w);j<n*(x+1)/w;j++)top=Math.max(top,Math.abs(pcm.left[j]),Math.abs(pcm.right[j]))
    const height=Math.min(h,Math.max(2,top*h*2.2))
    ctx2d.fillRect(x,(h-height)*.5,1,height)
  }
  ctx2d.fillStyle='#f5c481'
  for(const e of current.events!)if(names[e.kind])ctx2d.fillRect(w*e.time/current.duration,0,2,h)
}
function sync(){
  if(bus)seek.value=String(bus.position())
  button('play').textContent=bus?.playing()?'暂停':'播放'
  byId('time').textContent=Number(seek.value).toFixed(3)+' / '+current.duration.toFixed(3)+' s'
}
async function start(){
  const token=++generation
  ctx??=new AudioContext({sampleRate:rate})
  await ctx.resume()
  if(token!==generation)return
  bus??=transport(ctx,timelineBuffer(ctx,pcm,rate))
  bus.play(Number(seek.value)>=current.duration?0:Number(seek.value))
  sync()
}
function move(time:number){
  generation++
  bus?.pause()
  bus=undefined
  seek.value=String(Math.round(time*rate)/rate)
  sync()
}
function render(){
  const playing=bus?.playing()
  generation++
  bus?.pause()
  bus=undefined
  const mix=comparing?accepted:draft??accepted
  pcm=mixTimeline({...current,mix})
  draw()
  for(const t of ['music','sfx'])input(t).checked=!mix.muted.includes(t)
  input('duck').checked=mix.ducking
  solo.value=mix.solo??''
  for(const id of ['compare','accept','cancel'])button(id).disabled=!draft
  button('compare').textContent=comparing?'听预览':'听原版'
  byId('subtitle').textContent=comparing?'原版':draft?'预览中，采用后生效':'已采用'
  const trigger=mix.duckKinds?.map(k=>labels[k]??k).join('、')
  byId('readout').textContent='总线 '+mix.masterDb.toFixed(1)+' dB　音乐 '+mix.musicDb.toFixed(1)+' dB　音效 '+mix.sfxDb.toFixed(1)+
    ' dB　'+(trigger?trigger+'时':'')+'让位 '+(mix.ducking?mix.duckDb.toFixed(1)+' dB':'关')+'　'+
    Object.entries(mix.gainsDb).map(([k,v])=>(labels[k]??k)+' '+v.toFixed(1)+' dB').join('　')+
    (mix.muted.length?'　静音 '+mix.muted.map(k=>labels[k]??k).join('、'):'')
  sync()
  if(playing)void start()
}
function change(text:string){
  const {mix,unresolved}=planMix(text,draft??accepted)
  if(unresolved.length||!text.trim()){
    byId('subtitle').textContent='未应用，请说明声部和调整方式。'+unresolved.join('、')
    return
  }
  draft=mix
  comparing=false
  render()
}
function load(){
  const item=data.takes[select.value]
  current={duration:item.duration,sampleRate:rate,events:item.events,sfx:item.sfx.map(samples),
    music:{left:samples(item.left),right:samples(item.right)}}
  seek.max=String(current.duration)
  seek.value='0'
  const markers=byId('markers')
  markers.replaceChildren()
  for(const e of current.events!)if(names[e.kind]){
    const b=document.createElement('button')
    b.textContent=names[e.kind]+' '+e.time.toFixed(3)
    b.onclick=()=>move(e.time)
    markers.append(b)
  }
  render()
}
select.onchange=load
seek.oninput=()=>move(Number(seek.value))
button('rewind').onclick=()=>move(0)
button('play').onclick=()=>{
  if(bus?.playing()){bus.pause();sync()}else void start()
}
for(const [id,name] of [['music','音乐'],['sfx','音效'],['duck','音乐让位']]){
  input(id).onchange=()=>change((input(id).checked?'打开':'关闭')+name)
}
solo.onchange=()=>change(solo.value?'只听'+solo.value:'取消独听')
byId('edit').onsubmit=e=>{e.preventDefault();change(input('text').value)}
button('compare').onclick=()=>{comparing=!comparing;render()}
button('cancel').onclick=()=>{draft=undefined;comparing=false;render()}
button('accept').onclick=()=>{accepted=draft??accepted;draft=undefined;comparing=false;render()}
button('export').onclick=()=>{
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([wav(pcm,rate)],{type:'audio/wav'}))
  a.download=select.value+'.wav'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
input('text').value=data.command
load()
function tick(){sync();requestAnimationFrame(tick)}
tick()
