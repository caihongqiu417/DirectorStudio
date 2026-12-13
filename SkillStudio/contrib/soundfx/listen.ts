import {designSfx,editSfx,kinds,limits,materials,planSfx,renderSfx,validateSfx,type SfxKind,type SfxRecipe,type SfxPatch} from './index.js'
import example from './example.json' with {type:'json'}

const rate=48000
const byId=(id:string)=>document.getElementById(id)!
const input=(id:string)=>byId(id) as HTMLInputElement
const select=(id:string)=>byId(id) as HTMLSelectElement
const info=byId('info'),part=select('part'),scope=select('scope'),surface=select('material')
const canvas=byId('wave') as HTMLCanvasElement
const c=canvas.getContext('2d')!
const data=byId('data') as HTMLTextAreaElement
let accepted=designSfx(example.flow),candidate:SfxRecipe|undefined
const current=()=>candidate??accepted
const labels=['蓄力','出手','飞行','接触','落空','碎裂','护盾','位移','脚步','法阵']
for(const sel of [part,scope])kinds.forEach((k,i)=>sel.add(new Option(labels[i],k)))
materials.forEach((k,i)=>surface.add(new Option(['水晶','青铜','岩石','木质','风','水','脉冲','织物'][i],k)))
input('prompt').value=example.edit
for(const [label,prompt] of [['轻盈水晶',example.flow],['沉稳青铜',example.hold],['只改接触前段',example.edit],['贴近耳边','距离0.5米，音头软一点']]){
  const button=document.createElement('button')
  button.className='tag';button.textContent=label
  button.onclick=()=>{input('prompt').value=prompt;byId('design').click()}
  byId('ideas').append(button)
}

const controls={
  strength:'力度',distanceM:'距离 (米)',brightness:'亮度',pitch:'音高 (半音)',attackMs:'起音 (毫秒)',tailMs:'衰减 (毫秒)',
  transient:'瞬态',air:'气声',resonance:'共鸣',tension:'张力',space:'混响',variation:'变化量',gainDb:'增益 (dB)'
}
const fields=Object.keys(controls) as (keyof typeof controls)[]
function adjust(patch:SfxPatch){
  offer(editSfx(current(),{kind:(scope.value||undefined) as SfxKind|undefined,patch}))
}
for(const field of fields){
  const label=document.createElement('label'),readout=document.createElement('output'),dial=document.createElement('input')
  readout.id=field+'-value';dial.id=field;dial.type='range'
  const [min,max]=limits[field]
  dial.min=String(min);dial.max=String(max);dial.step=String(max===1?.01:max>100?1:.1)
  dial.oninput=()=>{readout.value=dial.value}
  dial.onchange=()=>adjust({[field]:Number(dial.value)})
  label.append(controls[field],readout,dial);byId('dials').append(label)
}
surface.onchange=()=>adjust({material:surface.value as SfxRecipe['material']})
function refresh(){
  const p=current(),values={...p,...p.events[scope.value as SfxKind]}
  surface.value=values.material
  for(const field of fields){
    input(field).value=String(values[field]);byId(field+'-value').textContent=input(field).value
  }
  data.value=JSON.stringify(p,null,2)
  for(const id of ['preview','cancel','accept'])(byId(id) as HTMLButtonElement).disabled=!candidate
}
scope.onchange=refresh
function mix(p:SfxRecipe){
  const seed=Math.round(Number(input('seed').value))||0
  const cue=example.cues.find(e=>e.kind===part.value)
  if(part.value)return renderSfx(p,{...(cue??{kind:part.value,time:0,duration:0}),seed:seed+(cue?.seed??41)},rate)
  const pcm=new Float32Array(Math.round(2.6*rate))
  for(const e of example.cues){
    const offset=Math.round(e.time*rate),x=renderSfx(p,{...e,seed:e.seed+seed},rate)
    for(let i=0;i<x.length&&offset+i<pcm.length;i++)pcm[offset+i]+=.88*x[i]
  }
  const peak=pcm.reduce((peak,v)=>Math.max(peak,Math.abs(v)),0)
  return peak>.82?pcm.map(x=>x*.82/peak):pcm
}
let context:AudioContext|undefined,source:AudioBufferSourceNode|undefined
let animation=0
function stop(){
  cancelAnimationFrame(animation)
  if(source){source.onended=null;source.stop();source=undefined}
}
function waveform(pcm:Float32Array,preview:boolean){
  c.clearRect(0,0,1600,244)
  c.fillStyle='#273746'
  for(let x=0;x<1600;x+=100)c.fillRect(x,0,2,244)
  c.fillStyle=preview?'#ffd48d':'#81e0cd'
  for(let i=0;i<400;i++){
    let peak=0
    for(let j=Math.floor(i*pcm.length/400);j<(i+1)*pcm.length/400;j++)peak=Math.max(peak,Math.abs(pcm[j]))
    const h=1+Math.sqrt(peak)*115
    c.fillRect(i*4,122-h,2.8,h*2)
  }
  byId('position').textContent=(preview?'预览':'原声')+' · '+(pcm.length/rate).toFixed(2)+' 秒'
}
function play(p:SfxRecipe){
  stop()
  const a=context??=new AudioContext()
  void a.resume()
  const pcm=mix(p),buffer=a.createBuffer(1,pcm.length,rate)
  buffer.getChannelData(0).set(pcm)
  waveform(pcm,p===candidate)
  const bg=c.getImageData(0,0,1600,244)
  const voice=source=a.createBufferSource()
  voice.buffer=buffer;voice.connect(a.destination)
  const start=a.currentTime
  function cursor(){
    c.putImageData(bg,0,0);c.fillStyle='#fff'
    c.fillRect((a.currentTime-start)/buffer.duration*1600,0,3,244)
    animation=requestAnimationFrame(cursor)
  }
  voice.onended=()=>{cancelAnimationFrame(animation);source=undefined;c.putImageData(bg,0,0)}
  voice.start(start);cursor()
}
function offer(p:SfxRecipe){
  stop()
  const old=current()
  const changed=kinds.filter(k=>JSON.stringify(p.events[k])!==JSON.stringify(old.events[k])||
    JSON.stringify(p.windows.filter(w=>w.kind===k))!==JSON.stringify(old.windows.filter(w=>w.kind===k)))
  if(changed.length===1){
    const target=changed[0]
    if(part.value||!example.cues.some(c=>c.kind===target))part.value=target
  }
  candidate=p;refresh();waveform(mix(p),true)
  info.textContent='预览待采用，可继续修改'
}
function propose(fn:()=>SfxRecipe){
  try{
    const next=fn()
    validateSfx(next)
    if(JSON.stringify(next)===JSON.stringify(current())){info.textContent='没有变化，试试指定材质或力度';return}
    offer(next);play(next)
  }catch(error){info.textContent=String(error)}
}
byId('design').onclick=()=>{
  let pending:string[]=[]
  propose(()=>{
    const result=planSfx(input('prompt').value,current(),scope.value?{kind:scope.value as SfxKind}:undefined)
    pending=result.unresolved
    return result.recipe
  })
  if(pending.length)info.textContent+='。未单独调整「'+pending.join('」「')+'」'
}
input('prompt').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)byId('design').click()}
byId('read').onclick=()=>propose(()=>{
  const value=JSON.parse(data.value)
  return value?.patch?editSfx(current(),value):value
})
byId('save').onclick=()=>{
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(accepted,null,2)],{type:'application/json'}))
  a.download='sound.sfx.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
byId('original').onclick=()=>play(accepted)
byId('preview').onclick=()=>play(current())
byId('stop').onclick=stop
byId('next').onclick=()=>{input('seed').value=String((Number(input('seed').value)+1)%1000000);play(current())}
input('seed').onchange=part.onchange=()=>{stop();waveform(mix(current()),!!candidate)}
byId('accept').onclick=()=>{accepted=current();closeEdit('已采用，可导出配方')}
byId('cancel').onclick=()=>closeEdit('已放弃预览')
function closeEdit(message:string){
  stop();candidate=undefined;refresh();waveform(mix(accepted),false);info.textContent=message
}
refresh();waveform(mix(accepted),false)
