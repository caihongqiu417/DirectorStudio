import {z} from 'zod'
import {barSeconds,designMusic,musicDuration,musicSchema,parts,partNames,proposeMusic,wave,type MusicEvent,type MusicRecipe,type Stereo} from './index.js'
import {examples} from './examples.js'
import {auditionMix,cuesFor,triggerCues} from './interactive.js'
import type {Stems} from '../mixlab/index.js'

declare const WORKER_JS:string
declare const PAIRS:{id:string;axis:string;promptA:string;promptB:string;gainA:number;gainB:number}[]
type Side='A'|'B'
type Lane='full'|'music'|'sfx'
const $=<T extends HTMLElement=HTMLButtonElement>(id:string)=>document.getElementById(id) as T
const select=(id:string)=>$<HTMLSelectElement>(id)
const mode=select('mode'),solo=select('solo'),scope=select('scope'),scrub=$<HTMLInputElement>('scrub')
const effect=select('effect'),pair=select('pair')
let lane:Lane='full',side:Side|undefined,duet:Side|undefined
let mixDb=-3,stems:Stems|undefined,extra:AudioBufferSourceNode|undefined,extraGain:GainNode|undefined
let previewEvents:MusicEvent[]|undefined,previousMode:string|undefined
let pairKey=''
const trimSchema=z.strictObject({music:z.int().min(0).max(100),sfx:z.int().min(0).max(100)})
type Trims=z.infer<typeof trimSchema>
let trims:Trims={music:100,sfx:100},newTrims:Trims|undefined
const listeningLevels=()=>!original&&newTrims?newTrims:trims
type Edit={recipe:MusicRecipe,events:MusicEvent[],mode:string,trims:Trims}
const sessions=new Map<string,{saved:MusicRecipe,events:MusicEvent[],trims:Trims,history:Edit[]}>()
const titles={flute:'木笛',horn:'圆号',harp:'竖琴',felt:'柔音钢琴',strings:'弦乐',finger:'指拨贝斯',skin:'手鼓',electric:'电吉他',analog:'合成器'}
const files=examples(),rate=48000
const scoreFile=z.strictObject({recipe:musicSchema,musicDb:z.number().min(-96).max(24).optional(),trims:trimSchema.optional(),events:z.array(z.strictObject({
  kind:z.string().max(32),time:z.number().min(0).max(2000),duration:z.number().min(0).max(120),seed:z.int()
})).max(512)})
let saved=files[0].recipe,events=files[0].events,candidate:MusicRecipe|undefined,original=false
let revision=0,worker:Worker|undefined,ctx:AudioContext|undefined,source:AudioBufferSourceNode|undefined
let pcm:Stereo|undefined,offset=0,epoch=0,playing=false
let gain:GainNode|undefined
const soundCache=new WeakMap<Stereo,AudioBuffer>()
const history:Edit[]=[]
const cache=new Map<string,Stems>()
let prefetch:Worker|undefined
const workerURL=URL.createObjectURL(new Blob([WORKER_JS],{type:'text/javascript'}))
const heard=()=>candidate&&!original?candidate:saved
const status=(s:string)=>$('notice').textContent=s
const seconds=(x:number)=>x.toFixed(2)+' s'
const wording:Record<string,string>={charge:'蓄势',release:'出手',flight:'飞行',contact:'命中',miss:'落空'}
function scenario():MusicEvent[]{
  const scenarioMode=original&&previousMode?previousMode:mode.value
  if(scenarioMode==='flat')return []
  const list=!original&&previewEvents?previewEvents:events
  if(scenarioMode==='story')return list
  return (list.length?list:cuesFor('contact',musicDuration(heard()))).map(e=>['contact','miss','hit','impact'].includes(e.kind)?{...e,kind:scenarioMode}:e)
}
function now(){
  if(!source||!ctx)return offset
  const x=ctx.currentTime-epoch,r=heard(),end=musicDuration(r),start=r.loop.startBar*barSeconds(r)
  return x<end?x:start+(x-start)%(end-start)
}
function stop(){
  offset=now()
  if(source&&gain&&ctx){
    const s=source,g=gain,t=ctx.currentTime
    g.gain.cancelAndHoldAtTime(t);g.gain.linearRampToValueAtTime(0,t+.008)
    s.onended=()=>{s.disconnect();g.disconnect()};s.stop(t+.009)
  }
  if(ctx&&extra&&extraGain){
    const s=extra,g=extraGain,t=ctx.currentTime
    g.gain.cancelAndHoldAtTime(t);g.gain.linearRampToValueAtTime(0,t+.008)
    s.onended=()=>{s.disconnect();g.disconnect()};s.stop(t+.009)
    extra=undefined;extraGain=undefined
  }
  source=undefined;gain=undefined
}
function start(){
  if(!pcm||!playing||!ctx)return
  stop()
  let b=soundCache.get(pcm)
  if(!b){
    b=ctx.createBuffer(2,pcm.left.length,rate)
    b.getChannelData(0).set(pcm.left);b.getChannelData(1).set(pcm.right)
    soundCache.set(pcm,b)
  }
  const s=ctx.createBufferSource()
  s.buffer=b;s.loop=true
  s.loopStart=Math.max(0,b.duration-musicDuration(heard())+heard().loop.startBar*barSeconds(heard()))
  s.loopEnd=b.duration
  gain=ctx.createGain();gain.gain.setValueAtTime(0,ctx.currentTime);gain.gain.linearRampToValueAtTime(1,ctx.currentTime+.008)
  s.connect(gain);gain.connect(ctx.destination)
  if(offset>=b.duration)offset=0
  epoch=ctx.currentTime-offset;s.start(0,offset);source=s
}
function seek(t:number){stop();offset=Math.max(0,Math.min(t,musicDuration(heard())-.001));start()}
function run(on:boolean){
  if(!on)duet=undefined
  playing=on
  if(on){ctx??=new AudioContext();void ctx.resume();start()}else stop()
  $('play').textContent=on?'Ⅱ 暂停':'▶ 播放'
  position()
}
function position(){
  const x=now(),d=musicDuration(heard())
  $('time').textContent=seconds(x)+' / '+seconds(d)
  scrub.value=String(x)
  $('cursor').style.left=x*100/d+'%'
}
function tick(){
  if(playing&&duet&&source&&now()>=5){
    if(duet==='A'){duet='B';choose('B',true)}
    else {run(false);seek(0);status('前奏对听结束，可切换到技能音效。')}
  }
  position()
  requestAnimationFrame(tick)
}
function keep(key:string,a:Stems){
  if(a.left.length<rate*70)cache.set(key,a)
  if(cache.size>3)cache.delete(cache.keys().next().value!)
}
function prepareB(){
  const clip=currentPair()
  const r=sessions.get(clip.id+'B')?.saved??{...designMusic(clip.promptB),seed:10207}
  const key=JSON.stringify([r,[],clip.gainB,undefined])
  if(cache.has(key))return
  const task=prefetch=new Worker(workerURL)
  task.onmessage=({data})=>{
    if(task===prefetch&&!data.error)keep(key,data)
    task.terminate()
  }
  task.onerror=()=>task.terminate()
  task.postMessage({r,e:[],rate,musicDb:clip.gainB})
}
function draw(){
  const c=$<HTMLCanvasElement>('wave'),w=c.clientWidth,h=c.clientHeight
  c.width=2*w;c.height=2*h
  const g=c.getContext('2d')!
  g.scale(2,2)
  const r=heard(),d=musicDuration(r)
  g.font='12px "Microsoft YaHei UI", sans-serif'
  for(let i=0;i<r.loop.endBar;i++){
    const x=i*w/r.loop.endBar
    g.fillStyle='#2b3a45';g.fillRect(x,30,1,122)
    if(w/r.loop.endBar>=24){g.fillStyle='#849da9';g.fillText(String(i+1),x+4,170)}
  }
  if(stems){
    for(const key of ['music','sfx'] as const){
      const current=stems[key],n=Math.round(d*rate),cy=key==='music'?66:127
      const color=key==='music'?'#75c6b3':'#ffbf81'
      g.fillStyle=lane==='full'||lane===key?color:'#4b5960'
      for(let i=0;i<w;i+=3){
        let peak=0
        const hi=Math.min(n,Math.floor((i+3)*n/w))
        for(let j=Math.floor(i*n/w);j<hi;j+=5)peak=Math.max(peak,Math.abs(current.left[j]),Math.abs(current.right[j]))
        const height=Math.max(.55,Math.min(26,(peak*listeningLevels()[key]/100)**.72*49))
        g.fillRect(i,cy-height,2,height*2)
      }
      g.fillText(key==='music'?'配乐':'音效',1,cy-25)
    }
  }else{
    g.fillStyle='#aabac3';g.fillText('正在合成分轨…',12,63)
  }
  const drawn:number[][]=[[],[]]
  const marks=scenario().filter(e=>Object.hasOwn(wording,e.kind)&&e.time<d)
  const short=w<marks.length*56
  // 同一小节内可能连发。先为接触与落空留位置，太挤时仍保留竖线。
  for(const e of [...marks].sort((a,b)=>Number(b.kind==='contact'||b.kind==='miss')-Number(a.kind==='contact'||a.kind==='miss')||a.time-b.time)){
    if(!Object.hasOwn(wording,e.kind)||e.time>=d||e.kind==='flight')continue
    const x=e.time*w/d
    g.fillStyle=e.kind==='miss'?'#c8a4f0':e.kind==='contact'?'#ffb773':'#c6d5dc'
    g.fillRect(x,30,1,119)
    const text=short?({charge:'蓄',release:'放',contact:'中',miss:'空'}[e.kind]??''):wording[e.kind]
    const width=g.measureText(text).width
    const center=Math.max(width/2,Math.min(w-width/2,x))
    const row=drawn.findIndex(items=>items.every(last=>Math.abs(last-center)>width+3))
    if(row>=0){
      g.fillText(text,center-width/2,row===0?12:26)
      drawn[row].push(center)
    }
  }
}
function buttons(){
  const r=heard(),section=r.sections.find(s=>s.id===scope.value)
  $('layers').replaceChildren(...parts.map(p=>{
    const b=document.createElement('button')
    const level=section?section.mix[p]:r.layers[p].gain
    const name=document.createElement('b'),inst=document.createElement('small'),amount=document.createElement('span')
    name.textContent=partNames[p];inst.textContent=titles[r.layers[p].instrument]
    amount.textContent=level?Math.round(level*100)+'%':'静音'
    b.append(name,inst,amount);b.classList.toggle('cut',!level)
    b.title=level?'点按静音':'恢复音量'
    b.onclick=()=>{original=false;const next=structuredClone(candidate??saved)
      const target=next.sections.find(s=>s.id===scope.value)
      const base=saved.sections.find(s=>s.id===scope.value)
      if(target)target.mix[p]=target.mix[p]?0:(base?.mix[p]||1)
      else next.layers[p].gain=next.layers[p].gain?0:(saved.layers[p].gain||1)
      draft(next,partNames[p]+' · '+(section?.name??'全曲'))}
    return b
  }))
  $('parts').replaceChildren()
  let bar=0
  for(const s of r.sections){
    if(bar>=r.loop.endBar)break
    const b=document.createElement('button'),pos=bar*barSeconds(r)
    b.textContent=s.name;b.style.flex=String(Math.min(r.loop.endBar-bar,s.bars))
    b.setAttribute('aria-pressed',String(s.id===scope.value))
    b.onclick=()=>{scope.value=s.id;seek(pos);buttons()}
    $('parts').append(b)
    bar+=s.bars
  }
}
// 两条推子在共享动态处理之后、监听选择之前。保留已渲染的分轨，避免拖动时重算整曲。
function balance(input:Stems):Stereo{
  const mix=listeningLevels(),a=lane==='sfx'?0:mix.music/100,b=lane==='music'?0:mix.sfx/100
  if(a===1&&b===1)return input
  if(a===1&&!b)return input.music
  if(!a&&b===1)return input.sfx
  const apply=(ch:'left'|'right')=>{
    const music=input.music[ch],fx=input.sfx[ch],data=new Float32Array(music.length)
    for(let i=0;i<data.length;i++)data[i]=music[i]*a+fx[i]*b
    return data
  }
  return {left:apply('left'),right:apply('right')}
}
const faders={music:$<HTMLInputElement>('levelMusic'),sfx:$<HTMLInputElement>('levelSfx')}
function readLevels(){
  for(const p of ['music','sfx'] as const){
    const value=listeningLevels()[p]
    faders[p].value=String(value);faders[p].disabled=!stems
    $(p==='music'?'readMusic':'readSfx').textContent=value+'%'
  }
}
function monitor(){
  for(const name of ['music','sfx','full'] as const)$(name).setAttribute('aria-pressed',String(lane===name))
  $('hit').disabled=$('miss').disabled=!stems||scenario().length>508||original
  $('playNote').classList.toggle('busy',!stems)
  $('playNote').textContent=!stems?'合成中…':(duet?'前奏 '+duet+' · ':'')+
    (!scenario().length?'原曲 · 选择合听或从此处起招，加入技能声音':
    (lane==='music'?'配乐轨 · 保留技能引起的变化':lane==='sfx'?'音效轨 · '+(wording[effect.value]??'全部事件'):'配乐 + 技能音效')+
    '　'+scenario().filter(e=>e.kind==='charge'&&e.time<musicDuration(heard())).length+' 次起招')
  readLevels()
  if(stems)pcm=balance(stems)
  if(side)$('explain').textContent='当前 '+pair.value+side+'　·　点 A 或 B 从同一位置切换。连续听前奏会隐藏技能音效。'
  else $('explain').textContent='点 A 或 B 从同一位置切换。点连续听前奏会依次播放两首的开头。'
  draw()
}
function update(carry=false){
  if(!carry)stop()
  prefetch?.terminate();prefetch=undefined
  worker?.terminate();worker=undefined
  const current=++revision
  pcm=undefined;stems=undefined
  const r=structuredClone(heard()),e=scenario(),d=musicDuration(r)
  if(offset>=d)offset=0
  scrub.max=String(d)
  $('title').textContent=r.title
  $('desc').textContent=[r.beatsPerBar+'/4',r.bpm+' BPM',r.loop.endBar+' 小节',candidate?(original?'原版':'候选试听'):'已采用'].join('  ·  ')
  const id=scope.value
  scope.replaceChildren(new Option('全曲',''),...r.sections.map((s,i)=>new Option('第'+(i+1)+'段 · '+s.name,s.id)))
  if(r.sections.some(s=>s.id===id))scope.value=id
  $('ab').disabled=$('accept').disabled=$('cancel').disabled=!candidate
  $('ab').textContent=original?'听候选':'对比原版'
  $('undo').disabled=!!candidate||!history.length
  $('water').disabled=$('thunder').disabled=$('open').disabled=!!candidate
  for(const name of ['choiceA','choiceB','duet','pair'])$(name).disabled=!!candidate
  $('choiceA').setAttribute('aria-pressed',String(side==='A'));$('choiceB').setAttribute('aria-pressed',String(side==='B'))
  $('water').classList.toggle('on',r.title===files[0].recipe.title)
  $('thunder').classList.toggle('on',r.title===files[1].recipe.title)
  buttons()
  if(solo.value)for(const p of parts)if(p!==solo.value)r.layers[p].gain=0
  const fxKind=effect.value||undefined
  const key=JSON.stringify([r,e,mixDb,fxKind])
  function ready(a:Stems){
    if(current!==revision)return
    keep(key,a)
    stems=a;monitor();$('wav').disabled=false;start()
    if(duet==='A')prepareB()
  }
  const cached=cache.get(key)
  if(cached){ready(cached);return}
  $('wav').disabled=true;monitor()
  worker=new Worker(workerURL)
  worker.onmessage=({data})=>{
    if(current!==revision)return
    worker?.terminate();worker=undefined
    if(data.error){status(data.error);$('playNote').textContent=data.error;run(false);return}
    ready(data)
  }
  worker.onerror=()=>{status('合成线程启动失败，请重新打开试听页');run(false)}
  worker.postMessage({r,e,rate,musicDb:mixDb,fxKind})
}
function draft(r:MusicRecipe,message:string){
  original=false;duet=undefined;candidate=!previewEvents&&!newTrims&&JSON.stringify(r)===JSON.stringify(saved)?undefined:r
  status(message);update()
}
function load(r:MusicRecipe,e:MusicEvent[],db=-3,levels:Trims={music:100,sfx:100}){
  remember()
  run(false);offset=0;history.splice(0);scope.value='';solo.value='';mode.value='story'
  lane='full';mixDb=db;side=undefined;effect.value='';previewEvents=undefined;pairKey='';previousMode=undefined
  saved=r;events=e;candidate=undefined;original=false;trims=levels;newTrims=undefined
  status('点乐段定位，点声部静音。');update()
}
function download(name:string,data:BlobPart,type:string){
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}))
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000)
}
function remember(){
  if(pairKey)sessions.set(pairKey,{saved,events,trims,history:[...history]})
}
const currentPair=()=>PAIRS[pair.selectedIndex]!
function labels(){
  const clip=currentPair()
  for(const s of ['A','B'] as const)$('choice'+s).querySelector('div')!.textContent=clip[`prompt${s}`]
}
function choose(which:Side,reset=false,autoplay=true){
  if(candidate)return
  stop();remember()
  if(!side||reset){offset=0;mode.value='flat';lane='music'}
  if(!autoplay)run(false)
  const clip=currentPair()
  pairKey=clip.id+which;side=which
  const last=sessions.get(pairKey)
  saved=last?.saved??{...designMusic(clip[`prompt${which}`]),seed:10207}
  mixDb=clip[`gain${which}`]
  trims=last?.trims??{music:100,sfx:100};newTrims=undefined
  events=last?.events??[]
  history.splice(0,history.length,...(last?.history??[]))
  original=false;previewEvents=undefined;previousMode=undefined
  scope.value=solo.value=effect.value=''
  status(last?.history.length?'含本次采用的修改，可撤销。':'播放 '+pairKey+' · '+clip.axis+'对照')
  update()
  if(autoplay&&!playing)run(true)
}
for(const clip of PAIRS){
  const a=clip.promptA.split(/[，。]/),b=clip.promptB.split(/[，。]/)
  const i=a.findIndex((s,j)=>s!==b[j])
  pair.add(new Option(clip.id+' · '+clip.axis+'　'+a[i]+' / '+b[i],clip.id))
}
labels()
pair.onchange=()=>{duet=undefined;labels();choose('A',true,false)}
for(const s of ['A','B'] as const)$('choice'+s).onclick=()=>{duet=undefined;choose(s)}
$('duet').onclick=()=>{duet='A';choose('A',true)}
for(const p of parts)solo.add(new Option(partNames[p],p))
scope.onchange=buttons
for(const p of ['music','sfx'] as const){
  const input=faders[p],label=p==='music'?'配乐':'音效'
  input.oninput=()=>{$(p==='music'?'readMusic':'readSfx').textContent=input.value+'%'}
  input.onchange=()=>{
    const changed={...(newTrims??trims),[p]:+input.value}
    newTrims=changed.music===trims.music&&changed.sfx===trims.sfx?undefined:changed
    draft(candidate??saved,label+'音量 '+input.value+'%'+(p==='sfx'&&!scenario().length?' · 点合听可加入技能声音':''))
  }
}
solo.onchange=()=>{
  duet=undefined;lane=solo.value?'music':'full';effect.value=''
  update()
}
mode.onchange=()=>{
  duet=undefined;effect.value=solo.value=''
  lane=mode.value==='flat'?'music':'full'
  update()
}
function listen(name:Lane,focus='',effectChanged=false){
  duet=undefined
  const lastMode=mode.value,lastEffect=effect.value,lastSolo=solo.value
  if(name!=='music'&&!scenario().length)mode.value=events.length?'story':'contact'
  if((focus==='contact'||focus==='miss')&&!scenario().some(e=>e.kind===focus))mode.value=focus
  effect.value=focus;solo.value=''
  lane=name
  stop()
  if(name==='sfx'&&(!playing||focus)){
    const first=scenario().find(e=>!focus||focus===e.kind)
    if(first)offset=Math.max(0,first.time-.2)
    else status('这条事件表中没有该类声音。')
  }
  if(effectChanged||lastMode!==mode.value||lastEffect!==focus||lastSolo)update()
  else{monitor();start()}
  if(!playing)run(true)
}
for(const name of ['music','sfx','full'] as const)$(name).onclick=()=>listen(name)
effect.onchange=()=>listen('sfx',effect.value,true)
function insert(kind:'contact'|'miss'){
  if(!stems||original)return
  duet=undefined
  const list=previewEvents??(events.length?events:scenario()),r=heard(),seed=(r.seed+2711+list.length*31)>>>0
  if(list.length>508){status('当前事件表已满。');return}
  if(now()>musicDuration(r)-2.6)seek(0)
  const carry=lane!=='sfx'&&!solo.value&&!effect.value
  let t=now()
  if(carry){
    // 先在当前配乐上发声，工作线程合成整首后在同一时刻淡入正式分轨。
    if(!playing)run(true)
    const sound=auditionMix({...r,master:0},triggerCues(kind,0,seed),3,rate,{mode:'fx'})
    const ac=ctx!,b=ac.createBuffer(2,sound.left.length,rate)
    b.getChannelData(0).set(sound.left);b.getChannelData(1).set(sound.right)
    extra=ac.createBufferSource();extra.buffer=b;extraGain=ac.createGain()
    extraGain.gain.value=listeningLevels().sfx/100
    extra.connect(extraGain);extraGain.connect(ac.destination)
    const at=ac.currentTime+.028
    t=now()+.028
    extra.start(at)
    for(const point of [.82,1.36]){
      const a=gain!.gain
      a.setValueAtTime(1,at+point-.07);a.linearRampToValueAtTime(.46,at+point)
      a.linearRampToValueAtTime(1,at+point+.32)
    }
  }
  previousMode??=mode.value
  previewEvents=[...list,...triggerCues(kind,t,seed)].sort((a,b)=>a.time-b.time)
  candidate=structuredClone(r);original=false;mode.value='story';lane='full';effect.value=solo.value=''
  status(seconds(t)+' 起招 · '+seconds(t+1.36)+' '+wording[kind]+'。采用后保留。')
  update(carry)
  if(!playing)run(true)
}
$('hit').onclick=()=>insert('contact')
$('miss').onclick=()=>insert('miss')
$('play').onclick=()=>run(!playing)
$('start').onclick=()=>{duet=undefined;seek(0)}
$('seam').onclick=()=>{duet=undefined;seek(musicDuration(heard())-2.5);run(true)}
scrub.oninput=()=>{duet=undefined;seek(+scrub.value)}
$('ab').onclick=()=>{original=!original;update()}
$('cancel').onclick=()=>{
  if(previousMode)mode.value=previousMode
  candidate=previewEvents=previousMode=newTrims=undefined;original=false;status('已放弃候选');update()
}
$('accept').onclick=()=>{if(candidate){
  history.push({recipe:saved,events,mode:previousMode??mode.value,trims})
  if(previewEvents){events=previewEvents;mode.value='story'}
  if(newTrims)trims=newTrims
  saved=candidate;candidate=previewEvents=previousMode=newTrims=undefined;original=false;status('已采用，可保存乐谱');update()
}}
$('undo').onclick=()=>{
  const last=history.pop()
  if(last){saved=last.recipe;events=last.events;mode.value=last.mode;trims=last.trims}
  status('已撤销');update()
}
$('save').onclick=()=>download(pairKey+saved.title+'.music.json',JSON.stringify({recipe:saved,events,musicDb:mixDb,trims},null,2),'application/json')
$('wav').onclick=()=>{
  if(!pcm)return
  const n=Math.round(musicDuration(heard())*rate)
  const label=wording[effect.value]??(solo.value||{music:'配乐',sfx:'音效',full:'合听'}[lane])
  download(pairKey+heard().title+'-'+label+'.wav',wave({left:pcm.left.subarray(0,n),right:pcm.right.subarray(0,n)},rate),'audio/wav')
}
$('open').onclick=()=>$<HTMLInputElement>('file').click()
$<HTMLInputElement>('file').onchange=async()=>{
  const input=$<HTMLInputElement>('file'),f=input.files?.[0];input.value=''
  if(!f)return
  try{
    if(f.size>1500000)throw Error()
    const loaded=scoreFile.parse(JSON.parse(await f.text()))
    load(loaded.recipe,loaded.events,loaded.musicDb,loaded.trims);status('已打开乐谱和技能事件')
  }catch{status('打不开这份乐谱，请选择有效的 .music.json 文件。')}
}
files.forEach(x=>$(x.file).onclick=()=>load(x.recipe,x.events))
const cmd=$<HTMLInputElement>('command')
document.querySelectorAll<HTMLButtonElement>('#suggest button').forEach(b=>b.onclick=()=>{
  scope.value='';buttons();cmd.value=b.textContent!;cmd.focus()
})
document.querySelector('form')!.onsubmit=async e=>{
  e.preventDefault()
  if(!cmd.value.trim())return
  const r=candidate??saved
  try{
    const {recipe,unresolved}=await proposeMusic(cmd.value,r,undefined,scope.value||undefined)
    if(JSON.stringify(recipe)===JSON.stringify(r)){status('未改动。请核对选段、声部和说法。');return}
    draft(recipe,unresolved.length?'未处理 · '+unresolved.join('，'):'正在预览 · '+cmd.value)
  }catch(error){status(String(error))}
}
document.onkeydown=e=>{
  if(e.code==='Space'&&e.target===document.body){e.preventDefault();run(!playing)}
}
window.onresize=draw
if(document.querySelector('[data-comparison]'))choose('A',true,false)
else load(saved,events)
tick()
