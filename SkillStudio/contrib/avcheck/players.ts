import {homedir as reviewHome} from 'node:os'
import {createHash} from 'node:crypto'
import {writeFile} from 'node:fs/promises'
import {sibling} from './neighbors.js'
const out=reviewHome() + '/Documents/SkillStudioDev/contrib/avcheck/'
type Axis='风格'|'情绪'|'用途'
export interface Brief {style:string; mood:string; use:string}
export interface Pair {axis:Axis; a:Brief; b:Brief; promptA:string; promptB:string}
const styles=['爵士','蓝调','民谣','电子乐','摇滚','古典']
const moods=['悠闲自在','舒缓','有点紧张','开心','孤独','充满期待','不安','温暖']
const uses=['两个人聊天','打到关键回合','讲一段往事','第一次走进陌生地方','等朋友回来','追赶逐渐远去的人']
export function playerBriefs(seed:number):Pair[]{
  let state=seed>>>0
  const pick=(options:string[])=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return options[Math.floor(state/2**32*options.length)]}
  const axes:Axis[]=['风格','情绪','用途']
  return Array.from({length:18},(_,i)=>{
    const a={style:pick(styles),mood:pick(moods),use:pick(uses)}, b={...a}, axis=axes[i%3]
    if(i===0)Object.assign(a,{style:'爵士',mood:'悠闲自在',use:'两个人聊天'})
    Object.assign(b,a)
    if(axis==='风格')b.style=i===0?'蓝调':pick(styles.filter(s=>s!==a.style))
    if(axis==='情绪')b.mood=pick(moods.filter(s=>s!==a.mood))
    if(axis==='用途')b.use=pick(uses.filter(s=>s!==a.use))
    const line=(x:Brief)=>i%2===0?`这段是${x.use}，我想听${x.style}，感觉${x.mood}一点。`:`来点${x.style}吧。${x.use}的时候放，听起来要${x.mood}。`
    return {axis,a,b,promptA:line(a),promptB:line(b)}
  })
}
function digest(...channels:Float32Array[]){
  const h=createHash('sha256')
  for(const channel of channels)h.update(new Uint8Array(channel.buffer,channel.byteOffset,channel.byteLength))
  return h.digest('hex')
}
function rms(pcm:Float32Array,first=0,end=pcm.length){
  let energy=0
  for(let i=first;i<end;i++)energy+=pcm[i]**2
  return Math.sqrt(energy/Math.max(1,end-first))
}
export const playerSfx=[
  {kind:'step',text:'脚步再轻一点，别吵醒旁边的人。',want:'quiet'},
  {kind:'step',text:'那几步走路的声音小一点，碰到东西时那声留着。',want:'quiet'},
  {kind:'flight',text:'飞过去的那声音轻一点，别盖住后面的人说话。',want:'quiet'},
  {kind:'dash',text:'冲出去的时候响一点，方便我听出来。',want:'loud'},
  {kind:'contact',text:'碰到的那一下响一点。脚步声我挺喜欢，留着。',want:'loud'},
  {kind:'shield',text:'挡住的时候要听得清些，再响一点。',want:'loud'},
  {kind:'contact',text:'碰一下就收住，后面那串响声太长了。',want:'short'},
  {kind:'release',text:'甩出去以后快点安静下来，前面那一下还挺好。',want:'short',preserveAttack:true},
  {kind:'field',text:'脚下亮起来以后，声音多留一会儿。',want:'long'},
  {kind:'miss',text:'擦过去以后还想听见一点尾巴。',want:'long'}
] as const
export async function runPlayerCases(seed:number,output=out) {
  const music=await sibling('music'), sfx=await sibling('soundfx'), mix=await sibling('mixlab')
  const rate=16000
  const cache=new Map<string,{hash:string;seconds:number;left:Float32Array;right:Float32Array}>()
  function evaluate(prompt:string){
    const {recipe,unresolved}=music.planMusic(prompt)
    const fixed={...recipe,seed:10207}, key=JSON.stringify(fixed)
    let audio=cache.get(key)
    if(!audio){
      const seconds=music.musicDuration(fixed)
      const stereo=music.renderMusic(fixed,[],seconds,rate)
      audio={seconds,...stereo,hash:digest(stereo.left,stereo.right)}
      cache.set(key,audio!)
    }
    return {audio:audio!,unresolved,recipe:fixed}
  }
  const bgm=[]
  for(const [i,pair] of playerBriefs(seed).entries()){
    const a=evaluate(pair.promptA), b=evaluate(pair.promptB)
    if(i===0)for(const [label,x] of [['a',a],['b',b]] as const){
      await writeFile(output+'player-bgm-'+label+'.wav',mix.wav(x.audio,rate))
      await writeFile(output+'player-bgm-'+label+'.json',JSON.stringify(x.recipe,null,2))
    }
    bgm.push({...pair,status:a.audio.hash===b.audio.hash?'fail':'pcm-change',
      seconds:[a.audio.seconds,b.audio.seconds],pcm:[a.audio.hash,b.audio.hash],unresolved:[a.unresolved,b.unresolved],
      listening:'未做盲听风格/情绪/用途识别'})
  }
  const effects=[]
  for(const item of playerSfx){
    const base=sfx.designSfx('整体用水晶'), candidate=sfx.designSfx(item.text,structuredClone(base))
    const render=(r:unknown,kind:string)=>sfx.renderSfx(r,{kind,time:0,duration:0.8,seed:201},rate) as Float32Array
    const a=render(base,item.kind), b=render(candidate,item.kind)
    const keep=item.kind==='step'?'contact':'step', protectedSame=digest(render(base,keep))===digest(render(candidate,keep))
    const tail=(p:Float32Array)=>rms(p,Math.round(rate*0.2))/Math.max(rms(p,0,Math.round(rate*0.12)),1e-12)
    const one=item.want==='quiet'||item.want==='loud'?rms(a):tail(a), two=item.want==='quiet'||item.want==='loud'?rms(b):tail(b)
    const changeDb=20*Math.log10(Math.max(two,1e-12)/Math.max(one,1e-12))
    const pass=(item.want==='quiet'||item.want==='short'?changeDb< -1:changeDb>1)&&protectedSame
    effects.push({...item,protected:keep,protectedSame,changeDb,metric:item.want==='quiet'||item.want==='loud'?'整段 RMS':'尾段对起音 RMS',status:pass?'pass':'fail'})
  }
  // Begin from an actual previously accepted full score. A volume-only edit must keep the tune and pace.
  const followups=[]
  for(const prompt of ['两个人说话这段，配乐小声一点，还是刚才那首。',
    '别换曲子，就是他们聊天的时候音乐有点盖住声音，轻一点。',
    '这次想要蓝调的味道，他们还是在聊天，音乐别比刚才响。',
    '讲这段往事时我希望更温暖一点，别把它变成打斗的感觉。']){
    const first=evaluate('两个人在聊天，来点悠闲的爵士。')
    const old=first.recipe, next=music.planMusic(prompt,structuredClone(old))
    const sound=music.renderMusic(next.recipe,[],music.musicDuration(next.recipe),rate)
    const diffDb=20*Math.log10(Math.max(rms(sound.left),1e-12)/Math.max(rms(first.audio.left),1e-12))
    const sameTune=old.bpm===next.recipe.bpm&&old.beatsPerBar===next.recipe.beatsPerBar&&
      JSON.stringify(old.sections.map((s:{notes:unknown})=>s.notes))===JSON.stringify(next.recipe.sections.map((s:{notes:unknown})=>s.notes))
    const changed=digest(sound.left,sound.right)!==first.audio.hash
    const volumeOnly:boolean=followups.length<2
    const status:'pass'|'fail'|'pcm-change'=volumeOnly?(diffDb< -1&&sameTune?'pass':'fail'):
      changed&&(followups.length!==2||diffDb<=0.5)?'pcm-change':'fail'
    followups.push({first:'两个人在聊天，来点悠闲的爵士。',prompt,volumeOnly,sameTune,changed,diffDb,status,unresolved:next.unresolved})
  }
  const report={seed,rate,pairs:bgm,followups,sfx:effects}
  await writeFile(output+'players.json',JSON.stringify(report,null,2))
  return report
}
