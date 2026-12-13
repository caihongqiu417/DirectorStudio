// Independent, seekable accompaniment. Positive pitch looks down, yaw turns toward +X.
// The engine owns its skeleton, gaze target and world transform. Angles in radians.
import {smallGroup} from './group.mjs'
const saturate=x=>Math.max(0,Math.min(1,x))
const ease=x=>(x=saturate(x),x*x*(3-2*x))
const pulse=(x,mid,width)=>ease(1-Math.abs(x-mid)/width)
const cache=new WeakMap()
function speech(c,fps){
  if(cache.has(c))return cache.get(c)
  const pcm=atob(c.pcm||''), win=24000/fps
  let max=0
  const rms=Array.from({length:Math.ceil(pcm.length/(2*win))},(_,i)=>{
    let sum=0
    for(let j=2*Math.round(i*win);j<Math.min(pcm.length,2*Math.round((i+1)*win));j+=2){
      const a=pcm.charCodeAt(j)|pcm.charCodeAt(j+1)<<8
      sum+=((a<<16)>>16)**2
    }
    const v=Math.sqrt(sum/win)
    max=Math.max(v,max)
    return v
  })
  const volume=rms.map(x=>saturate((x-60)/Math.max(1500,max*.68))**.67)
  const end=Math.max(.05,(volume.findLastIndex(x=>x>.15)+1)/fps)
  // Choose a stressed syllable, leaving room for preparation and recovery.
  let accent=.32*end,score=0
  for(let n=1;n<volume.length-1;n++){
    const v=(volume[n-1]+volume[n]+volume[n+1])*pulse(n/fps,end*.44,.55*end)
    if(v>score){score=v;accent=n/fps}
  }
  const info={volume,accent,end}
  cache.set(c,info)
  return info
}
export const attitudes=['auto','soft','avoid','ask','firm','still']
export function attitude(cue){
  if(cue.attitude&&cue.attitude!=='auto'&&attitudes.includes(cue.attitude))return cue.attitude
  const text=cue.text||''
  if(!text)return 'still'
  if(/…|^(嗯|呃|那个|我就|算了|没什么|也没有|我只是|不用了)/.test(text))return 'avoid'
  if(/[?？]|[吗么呢]$/.test(text))return 'ask'
  if(/[!！]|^(别|不许|不准|不行|够了|住手|停)/.test(text))return 'firm'
  if(/谢谢|好啊|好呀|行啊|笑|放心|我来|我去|等你|一起|说定|知道了|答应/.test(text))return 'soft'
  return 'plain'
}
export function performanceAt(take,frame,actor){
  const t=frame/take.fps
  const index=take.cast.findIndex(p=>p.id===actor)
  const side=index%2?-1:1
  const phase=index*2.71
  let yaw=0,pitch=0,roll=0,smile=0,brow=0,jaw=0,lean=0,turn=0,blink=0,eyesX=0,eyesY=0
  let gesture=null
  const period=3.25+.41*(index%3)
  blink=pulse((t+.69*index)%period,1.93,.101)
  for(const [n,c] of take.cues.entries()){
    const d=(frame-c.frame)/take.fps,len=c.frames/take.fps
    if(d<-.38||d>len+.8)continue
    const active=c.actor===actor
    const observer=!active&&c.target!==actor
    if(observer&&(!smallGroup(take)||!c.text))continue
    const style=attitude(c),ask=style==='ask',hesitate=style==='avoid',gentle=style==='soft',firm=style==='firm'
    const {volume,accent,end}=speech(c,take.fps)
    const speak=!!c.text
    const a=ease((d+.2)/.5)*ease((len+.3-d)/.55)
    if(observer){
      // Stagger registration of the stressed syllable. A listener about
      // to interrupt takes a breath towards the end of the line. Others
      // settle back. No borrowed mouth animation or simulated impact.
      const reply=take.cues[n+1]?.actor===actor
      const offset=.14+.085*((index+n)%3)
      const notice=pulse(d,accent+offset,.44)
      const settle=pulse(d,Math.min(len,end)+offset-.13,.56)
      const inhale=reply?pulse(d,len-.035,.47):0
      eyesY-=(ask?.055:.028)*pulse(d,accent+offset-.11,.32)
      brow+=(ask?.31:firm?.27:.14)*notice+.14*inhale
      turn+=side*(.056*notice-.032*settle)
      lean+=(firm?-.052:.032)*notice+.054*inhale
      pitch+=(firm||ask?-.047:.034)*notice+.043*settle-.082*inhale
      roll+=side*(ask?.079:.037)*notice
      if(gentle)smile+=.28*settle
      if(!reply&&(index+n)%3===0)blink=Math.max(blink,pulse(d,end+offset,.096))
      continue
    }
    if(!active){
      // A firm interruption following an approach starts with an open arm
      // towards the walker. Keep the stop gesture separate from a skill block.
      const next=take.cues[n+1]
      if(smallGroup(take)&&c.action==='approach'&&next?.actor===actor&&
        next.target===c.actor&&next.action==='speak'&&attitude(next)==='firm'){
        const stop=ease((d-.14)/.49)*ease((len+.24-d)/.56)
        const catchUp=pulse(d,.71,.42)
        if(stop>(gesture?.weight||0))gesture={capture:1,frame:181+17*ease((d-.13)/1.08),weight:.78*stop,hand:-1}
        lean+=.052*stop-.042*catchUp
        pitch-=.079*catchUp
        brow+=.29*stop
      }
      // The reaction can carry into the next shot. One glance or a nod is enough.
      if(speak){
        if(c.reaction==='stunned'){
          // Register the last word with the eyes first. Let the body settle
          // behind them, then break eye contact. No conversational smile or nod.
          const w=ease((d-end+.52)/.46)*ease((len+.34-d)/.46)
          const sink=ease((d-end-.12)/.54)*w
          const look=pulse(d,end+.07,.44)
          eyesY+=.076*sink-.042*look
          eyesX+=side*.073*sink
          brow+=.62*w-.35*sink
          lean-=.072*w
          pitch+=.085*sink-.052*w
          yaw-=.073*side*sink
          roll+=.094*side*w
          jaw=Math.max(jaw,.22*w)
          blink=blink*(1-w)+pulse(d,end+.48,.086)
          continue
        }
        const respond=end*(ask?.74:.84)+.097
        const listen=pulse(d,respond,.46)
        const nod=pulse(d,respond+.13,.226)-.45*pulse(d,respond+.35,.24)
        pitch+=ask?-.047*listen:(.045+.038*Number(gentle))*nod
        roll+=side*(ask?.071:.027)*listen
        brow+=ask?.36*listen:.12*listen
        lean+=(ask||hesitate?.041:.017)*listen
        if(gentle||hesitate)smile+=(gentle?.43:.2)*pulse(d,respond+.15,.72)
        if(c.tailFrames===24&&!firm){
          const release=ease((d-end+.34)/.71)*ease((len+.31-d)/.4)
          smile+=(gentle?.44:.12)*release
          pitch+=.098*pulse(d,end+.34,.45)
          roll-=side*.065*release
          blink=Math.max(blink,pulse(d,end+.205,.107))
        }
        if(firm){pitch-=.057*listen;lean-=.042*listen}
      }
      continue
    }
    if(speak){
      const f=frame-c.frame
      if(f>=0&&f<c.frames)jaw=.19*(volume[f-1]||0)+.47*(volume[f]||0)+.28*(volume[f+1]||0)+.06*(volume[f+2]||0)
      const stress=pulse(d,accent,.25),release=pulse(d,accent+.22,.33)
      lean+=(firm?.103:ask?.065:hesitate?-.027:.024)*a
      pitch+=(firm?.082:.049)*stress-.035*release-(ask?.088:0)*pulse(d,end-.06,.46)
      yaw+=side*(.054*release+.028*stress)
      turn+=side*(firm?.127:hesitate?-.112:.062)*a
      roll+=side*(ask?.097:gentle?-.063:.029)*a
      brow+=(ask?.56:firm?0:.16)*a+.19*stress
      smile+=(gentle?.55:firm?0:ask?.12:.067)*a
      // Keep a purposeful approach on its addressee. A long utterance by
      // itself is no reason to glance at someone else half way through a step.
      const focused=smallGroup(take)&&c.action==='approach'&&firm
      if(!focused&&(hesitate||end>2.6||n===0&&!firm)){
        const center=hesitate?end*.38:end*.32
        const span=Math.min(.94,.42*end)
        const away=pulse(d,center,span+.16),glance=pulse(d+.115,center,span+.11)
        pitch+=(hesitate?.216:.107)*away
        yaw-=side*(hesitate?.33:.19)*away
        eyesX-=side*(.155*glance-.062*away)
        eyesY+=.123*glance
        blink=Math.max(blink,pulse(d,center-span*.54,.097))
      }
      if(style!=='still'&&c.action==='speak'&&end>.55){
        // Frame ranges of the simultaneous 18_08 / 19_08 performance, resampled at 30 Hz.
        const clip=ask?[1,10,50]:hesitate?[0,245,288]:gentle?[1,463,503]:firm?[0,346,396]:n%3===0?[1,471,520]:[0,471,519]
        const u=ease((d-accent+.73)/1.54)
        const weight=ease((d+.09)/.48)*ease((end+.22-d)/.56)*ease((accent+1.23-d)/.69)*(hesitate?.56:ask?.78:firm?.73:.72)
        if(weight>(gesture?.weight||0))gesture={capture:clip[0],frame:clip[1]+(clip[2]-clip[1])*u,weight,hand:-side}
      }
    }
    if(c.action==='react'){
      const recoil=pulse(d,.31,.32)
      lean-=.11*recoil;pitch-=.14*recoil;brow+=.76*a
      blink=Math.max(blink,pulse(d,.15,.086))
    }
    if(c.action==='approach'||c.action==='retreat'){
      if(smallGroup(take)&&firm&&c.action==='approach')lean+=.112*pulse(d,.42,.43)
      pitch+=.078*pulse(d,.28,.32)
      eyesY+=.082*pulse(d,.19,.29)
      turn+=side*.126*pulse(d,.54,.62)
    }
  }
  // Low amplitude living pose remains continuous across cuts.
  const breath=Math.sin(1.94*t+phase)
  return {jaw,blink,brow:saturate(brow),smile:saturate(smile),gesture,
    pitch:pitch+.017*breath,roll:roll+.015*Math.sin(t*1.43+phase),
    yaw:yaw+.021*Math.sin(2.03*t+phase),eyesX:eyesX+.015*Math.sin(3*t+phase),eyesY,
    lean:lean+.012*breath,turn:turn+.029*Math.sin(1.8*t+phase),breath}
}
