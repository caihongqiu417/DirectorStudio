import {homedir as reviewHome} from 'node:os'
import {audibleEnd} from './decay.js'
import {access,readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync,spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {catalog,referenceDoc} from './reference-catalog.js'
import {playerBriefs,playerSfx} from './players.js'
import {editSelection,eventLength,type SoundEdit} from './scoped-sfx.js'
import {sibling} from './neighbors.js'
const dir=reviewHome() + '/Documents/SkillStudioDev/contrib/avcheck/quality'
await mkdir(dir,{recursive:true})
const music=await sibling('music'), sfx=await sibling('soundfx'), mix=await sibling('mixlab')
const pcmHash=(...a:Float32Array[])=>{const h=createHash('sha256');for(const p of a)h.update(new Uint8Array(p.buffer,p.byteOffset,p.byteLength));return h.digest('hex')}
function ff(...args:string[]){
  return execFileSync('ffmpeg',['-v','info','-nostdin','-hide_banner',...args],{stdio:['ignore','ignore','pipe'],windowsHide:true})
}
function measure(file:string){
  const result=spawnSync('ffmpeg',['-nostdin','-hide_banner','-nostats','-i',file,'-af','loudnorm=print_format=json','-f','null','-'],{encoding:'utf8',windowsHide:true})
  if(result.status!==0)throw Error(result.stderr)
  const meters=JSON.parse(result.stderr.slice(result.stderr.lastIndexOf('{'),result.stderr.lastIndexOf('}')+1))
  const integrated=Number(meters.input_i),truePeak=Number(meters.input_tp)
  assert.ok(Number.isFinite(integrated)&&Number.isFinite(truePeak),'silent or invalid listening stimulus')
  return {integrated,truePeak}
}


function arrangement(recipe:{sections:{bars:number;notes:Record<string,number[][]>}[];beatsPerBar:number}) {
  const tracks:Record<string,{notes:number;offbeat:number}>=Object.create(null)
  for(const section of recipe.sections)for(const [role,notes] of Object.entries(section.notes)){
    const counts=tracks[role]??={notes:0,offbeat:0}
    counts.notes+=notes.length
    counts.offbeat+=notes.filter(([beat])=>Math.abs(beat-Math.round(beat))>.15).length
  }
  return {bars:recipe.sections.reduce((sum,s)=>sum+s.bars,0),tracks}
}
const rate=48000
const sources=[]
const rawInputs=new Map<string,{hash:string;seconds:number}>()
for(const item of [...catalog.map(c=>({id:c.id,ref:c.id,prompt:''})),
  {id:'direct-jazz',ref:'',prompt:'这段是两个人聊天，我想听爵士，感觉悠闲自在一点。'},
  {id:'direct-blues',ref:'',prompt:'这段是两个人聊天，我想听蓝调，感觉悠闲自在一点。'}]){
  const doc=item.ref?await referenceDoc(item.ref):{recipe:music.planMusic(item.prompt).recipe}
  const recipe=music.musicSchema.parse({...doc.recipe,seed:201})
  const roundtrip=music.musicSchema.parse(JSON.parse(JSON.stringify(recipe)))
  const seconds=music.musicDuration(recipe),pcm=music.renderMusic(recipe,[],seconds,rate)
  const again=music.renderMusic(roundtrip,[],seconds,rate)
  const hash=pcmHash(pcm.left,pcm.right)
  assert.equal(hash,pcmHash(again.left,again.right))
  const raw=join(dir,item.id+'.wav')
  await writeFile(raw,mix.wav(pcm,rate))
  rawInputs.set(item.id,{hash,seconds})
  const rawMeter=measure(raw)
  sources.push({id:item.id,seconds,notes:recipe.sections.reduce((n:number,s:{notes:Record<string,unknown[]>})=>n+Object.values(s.notes).reduce((sum,part)=>sum+part.length,0),0),hash,arrangement:arrangement(recipe),rawMeter})
}
let hasModel=true
for(const id of ['model-jazz','model-blues']){
  try{await access(join(dir,id+'.listen.json'))}catch{hasModel=false}
}
if(hasModel)for(const id of ['model-jazz','model-blues']){
  const {recipe}=JSON.parse(await readFile(join(dir,id+'.listen.json'),'utf8'))
  const seconds=music.musicDuration(recipe)
  const pcm=music.renderMusic(music.musicSchema.parse(recipe),[],seconds,rate)
  const file=join(dir,id+'.wav')
  await writeFile(file,mix.wav(pcm,rate))
  const hash=pcmHash(pcm.left,pcm.right)
  rawInputs.set(id,{hash,seconds})
  sources.push({id,seconds,notes:recipe.sections.reduce((n:number,s:{notes:Record<string,unknown[]>})=>n+Object.values(s.notes).reduce((sum,a)=>sum+a.length,0),0),hash,arrangement:arrangement(recipe),rawMeter:measure(file)})
}
// A common constant gain target for every stimulus. No compression or time-stretch.
const target=Math.min(-22,...sources.map(s=>s.rawMeter.integrated-1.5-s.rawMeter.truePeak))
const levels=[]
for(const asset of sources){
  const gain=target-asset.rawMeter.integrated
  const file=join(dir,asset.id+'.blind.wav')
  ff('-y','-i',join(dir,asset.id+'.wav'),'-af','volume='+gain.toFixed(5)+'dB','-c:a','pcm_s24le',file)
  const after=measure(file)
  assert.ok(Math.abs(after.integrated-target)<=0.15&&after.truePeak<=-1,'level matching')
  levels.push({...asset,gain,after})
}
const pairs=[
  {a:'swing-room',b:'blues-room',question:'哪段更接近摇摆爵士？',answer:'a',family:'reference',study:'room'},
  {a:'swing-road',b:'blues-road',question:'哪段更接近蓝调？',answer:'b',family:'reference',study:'road'},
  {a:'bossa-room',b:'bluegrass-room',question:'哪段更接近波萨诺瓦？',answer:'a',family:'reference',study:'room'},
  {a:'bossa-road',b:'bluegrass-road',question:'哪段更接近蓝草？',answer:'b',family:'reference',study:'road'},
  {a:'swing-road',b:'swing-road',question:'哪段更接近摇摆爵士？',answer:'same',family:'control',study:'road'},
  {a:'direct-jazz',b:'direct-blues',question:'哪段更接近悠闲对话里的蓝调？',answer:rawInputs.get('direct-jazz')!.hash===rawInputs.get('direct-blues')!.hash?'same':'b',family:'direct',study:'sdk'},
]
if(hasModel)pairs.push({a:'model-jazz',b:'model-blues',question:'哪段更接近悠闲对话里的蓝调？',answer:rawInputs.get('model-jazz')!.hash===rawInputs.get('model-blues')!.hash?'same':'b',family:'cpu-model',study:'room'})
for(const p of pairs){
  if(p.family==='reference'){
    assert.notEqual(rawInputs.get(p.a)!.hash,rawInputs.get(p.b)!.hash)
    assert.equal(rawInputs.get(p.a)!.seconds,rawInputs.get(p.b)!.seconds)
  }
}
await writeFile(join(dir,'blind-manifest.json'),JSON.stringify(pairs,null,2))
const effects:{seed:number;hz:number;kind:string;request:string;mode:string;db:number;endDelta:number;ratioPass:boolean;first120msIdentical:boolean;changedKinds:string[];passed:boolean}[]=[]
const sound=(recipe:unknown,kind:string,seed:number,rate:number,duration=1.2)=>sfx.renderSfx(recipe,{kind,time:0,duration,seed},rate) as Float32Array
const energy=(pcm:Float32Array,start=0,end=pcm.length)=>{let sum=0;for(let i=start;i<end;i++)sum+=pcm[i]**2;return sum/Math.max(1,end-start)}
for(const seed of [201,1821])for(const item of playerSfx){
  const hz=seed===201?24000:44100
  const base=sfx.designSfx(seed===201?'整体用水晶':'整体用木头'), kind=item.kind
  for(const mode of ['direct-text','selected-text','selected-button'] as const){
    const action:SoundEdit=({quiet:'quiet',loud:'loud',short:'short',long:'long'} as const)[item.want]
    const next=mode==='direct-text'?sfx.designSfx(item.text,structuredClone(base)):
      await editSelection(base,kind,undefined,1.2,mode==='selected-text'?'text':action,item.text)
    const duration=mode==='selected-button'?eventLength(1.2,undefined,action):1.2
    const a=sound(base,kind,seed,hz), b=sound(next,kind,seed,hz,duration)
    const value=(pcm:Float32Array)=>item.want==='short'||item.want==='long'?energy(pcm,Math.round(hz*.20))/Math.max(energy(pcm,0,Math.round(hz*.12)),1e-16):energy(pcm)
    const db=10*Math.log10(Math.max(value(b),1e-16)/Math.max(value(a),1e-16))
    const changedKinds=sfx.kinds.filter((k:string)=>k!==kind&&pcmHash(sound(next,k,seed,hz))!==pcmHash(sound(base,k,seed,hz)))
    const endDelta=audibleEnd(b,hz)-audibleEnd(a,hz)
    const ratioPass=(item.want==='short'||item.want==='quiet'?db< -1:db>1)&&!changedKinds.length
    const direction=(!changedKinds.length)&&(item.want==='short'?endDelta<=-.02:item.want==='long'?endDelta>=.02:ratioPass)
    const head=Math.round(hz*.12)
    if('preserveAttack' in item && mode==='selected-button' && seed===201){
      await writeFile(join(dir,'release-original.wav'),mix.wav({left:a,right:a},hz))
      await writeFile(join(dir,'release-shorter.wav'),mix.wav({left:b,right:b},hz))
      await writeFile(join(dir,'release-shorter.listen.json'),JSON.stringify({format:'avcheck/listen@1',lane:'sfx',kind,eventSeconds:duration,recipe:next},null,2))
    }
    const first120msIdentical=pcmHash(a.subarray(0,head))===pcmHash(b.subarray(0,head))
    const passed=direction&&(!('preserveAttack' in item)||first120msIdentical)
    effects.push({seed,hz,kind,request:item.text,mode,db,endDelta,ratioPass,first120msIdentical,changedKinds,passed})
  }
}
const matrix=[]
for(const seed of [18473,92311]){
  const cached=new Map<string,string>()
  const digest=(text:string)=>{
    const recipe={...music.planMusic(text).recipe,seed:10207}, key=JSON.stringify(recipe)
    let hash=cached.get(key)
    if(!hash){const p=music.renderMusic(recipe,[],music.musicDuration(recipe),16000);hash=pcmHash(p.left,p.right);cached.set(key,hash)}
    return hash
  }
  for(const pair of playerBriefs(seed))matrix.push({seed,axis:pair.axis,a:pair.promptA,b:pair.promptB,same:digest(pair.promptA)===digest(pair.promptB)})
}
const controls={windowIsolation:[] as unknown[]}
for(const seed of [201,1821])for(const kind of sfx.kinds)for(const action of ['text','quiet','loud','short','long'] as const){
  const hz=24000,base=sfx.designSfx('整体用水晶')
  const span:[number,number]=[0.014,0.147], next=await editSelection(base,kind,span,1.2,action,'响一点')
  const a=sound(base,kind,seed,hz), b=sound(next,kind,seed,hz)
  const lo=Math.round(span[0]*hz),hi=Math.round(span[1]*hz)
  const pristine=a.every((v,i)=>i>=lo&&i<hi||Object.is(v,b[i]))
  const audibleDiff=a.some((v,i)=>i>=lo&&i<hi&&Math.abs(v-b[i])>1e-6)
  const otherKinds=sfx.kinds.every((k:string)=>k===kind||pcmHash(sound(base,k,seed,hz))===pcmHash(sound(next,k,seed,hz)))
  controls.windowIsolation.push({seed,kind,action,pristine,audibleDiff,otherKinds})
  assert.ok(pristine&&otherKinds&&audibleDiff,'scope leaks: '+kind+' '+action)
}
const sourceDigests:Record<string,string>={}
for(const file of ['../soundfx/recipe.ts','../soundfx/synth.ts','../music/design.ts','../music/scores.ts','../music/proposals.ts','../music/render.ts','../music/instruments.ts','../mixlab/wav.ts','./references.json','./reference_build.py','./scoped-sfx.ts','./assist.ts']){
  sourceDigests[file]=createHash('sha256').update(await readFile(new URL(file,import.meta.url))).digest('hex')
}
const report={sourceDigests,recordedAt:new Date().toISOString(),levels,target,pairs,matrix,effects,controls,humanSessions:0,humanStatus:'未测'}
await writeFile(join(dir,'quality.json'),JSON.stringify(report,null,2))
console.log(JSON.stringify({references:catalog.length,target,levels:levels.map(x=>x.after.integrated),effects:['direct-text','selected-text','selected-button'].map(mode=>[mode,effects.filter(x=>x.mode===mode&&x.passed).length]),matrixSame:matrix.filter(p=>p.same).length,windows:controls.windowIsolation.length}))
