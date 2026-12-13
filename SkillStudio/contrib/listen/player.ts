import {rate,render,voiceSchema,type Voice,type Take} from './index.js'
const {take,miss,base,trials}=JSON.parse(document.getElementById('data')!.textContent!) as {
  take:Take;miss:Take;base:Voice;trials:{id:string;intent:string;patch:Partial<Voice>}[]
}
const byId=(id:string)=>document.getElementById(id)!
const select=(id:string)=>byId(id) as HTMLSelectElement
const slider=(id:string)=>byId(id) as HTMLInputElement
let ctx:AudioContext|undefined, active:AudioBufferSourceNode|undefined,serial=0
const choices=trials.map(()=>Math.random()<.5?'A':'B')
const answers=new Map<string,{choice:string;expected:string;range:string}>()
const trial=()=>trials[select('trial').selectedIndex]
function stop() { serial++;active?.stop();active=undefined }
async function play(t:Take,v:Voice,range:string) {
  stop()
  const request=serial
  ctx??=new AudioContext()
  await ctx.resume()
  if (request!==serial) return
  const data=render(t,v).mix
  const buffer=ctx.createBuffer(1,data.length,rate)
  buffer.getChannelData(0).set(data)
  const event=range==='release'?t.releases[0]:t.hits[0]
  const start=event && range!=='whole'?Math.max(0,event.at-.25):0
  const span=range==='whole'||!event?t.span:Math.min(t.span-start,.85)
  active=ctx.createBufferSource();active.buffer=buffer;active.connect(ctx.destination)
  active.start(0,start,span)
  byId('status').textContent='播放第 '+Math.round(start*t.fps)+' 至 '+Math.ceil((start+span)*t.fps-1)+' 帧'
}
for (const t of trials) select('trial').add(new Option('第 '+(select('trial').length+1)+' 题',t.id))
function refresh() {
  stop();byId('prompt').textContent=trial().intent
  const answer=answers.get(trial().id)
  byId('vote').textContent=answer?'已记录 '+answer.choice:''
}
select('trial').onchange=refresh;refresh()
for (const letter of ['A','B']) byId(letter.toLowerCase()).onclick=()=>play(take,
  choices[select('trial').selectedIndex]===letter?{...base,...trial().patch}:base,select('range').value)
byId('stop').onclick=stop
for (const [id,choice] of [['chooseA','A'],['chooseB','B'],['uncertain','听不出']]) byId(id).onclick=()=>{
  answers.set(trial().id,{choice,expected:choices[select('trial').selectedIndex],range:select('range').value})
  byId('vote').textContent='已记录 '+choice+'。已答 '+answers.size+' / '+trials.length+' 题。'
}
function download(name:string,data:unknown) {
  const href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  const link=document.createElement('a');link.href=href;link.download=name;link.click()
  setTimeout(()=>URL.revokeObjectURL(href),500)
}
byId('save').onclick=()=>download('听辨记录.json',{version:1,answers:Object.fromEntries(answers)})
let accepted={...base}
let imported:Voice|undefined
const current=():Voice=>({...imported??accepted,instrument:select('instrument').value as Voice['instrument'],
  registerHz:Number(slider('pitch').value),tailMs:Number(slider('tail').value)})
const readout=()=>{byId('hz').textContent=slider('pitch').value+' Hz';byId('ms').textContent=slider('tail').value+' ms'}
function reset(v=accepted) {
  select('instrument').value=v.instrument;slider('pitch').value=String(v.registerHz)
  slider('tail').value=String(v.tailMs);readout()
}
reset()
slider('pitch').oninput=readout;slider('tail').oninput=readout
const placement=()=>select('place').selectedIndex?miss:take
byId('old').onclick=()=>play(placement(),accepted,'whole')
byId('preview').onclick=()=>play(placement(),current(),'whole')
byId('accept').onclick=()=>{accepted=current();imported=undefined;byId('status').textContent='本页已采用。';stop()}
byId('cancel').onclick=()=>{imported=undefined;reset();byId('status').textContent='已恢复本页采用的设置。';stop()}
byId('exportVoice').onclick=()=>download('已采用音色.json',accepted)
slider('importVoice').onchange=async()=>{
  try {
    const file=slider('importVoice').files?.[0]
    if (!file) return
    imported=voiceSchema.parse(JSON.parse(await file.text()))
    reset(imported)
    byId('status').textContent='音色已进入候选，可以试听。'
  } catch { byId('status').textContent='音色文件无效，请检查字段和数值。' }
  slider('importVoice').value=''
}
