// Pause before a line, embedded in the cue PCM. Even older audio adapters can
// play the new timing. Only a speaking cue can be delayed, never an action.
import {validate} from './stage.mjs'
import {directing} from './director.mjs'
export function pauseBefore(take,index,frames){
  validate(take)
  const old=take.cues[index]
  if(!Number.isInteger(index)||old?.action!=='speak'||!old.text||
     !Number.isInteger(frames)||frames<0||frames>60)throw Error('只可在说话前留出 0 至 60 帧')
  const start=old.leadFrames??0
  const samples=atob(old.pcm)
  if(!Number.isInteger(start)||start<0||start>60||start>=old.frames||samples.length<start*1600||
    /[^\0]/.test(samples.slice(0,start*1600)))throw Error('对白留白与音轨不符')
  const diff=frames-start
  if(!diff)return take
  const cue={...old,frames:old.frames+diff,pcm:btoa('\0'.repeat(frames*1600)+samples.slice(start*1600))}
  if(frames)cue.leadFrames=frames
  else delete cue.leadFrames
  if(old.director){
    const {release,arrival,...style}=old.director
    cue.director=directing(take,{...cue,director:style})
  }
  const cues=take.cues.map((c,i)=>i<index?c:i===index?cue:{...c,frame:c.frame+diff})
  return validate({...take,cues,frames:take.frames+diff})
}
export function subtitleAt(c,f){
  const tail=c.tailFrames||0
  return c.text&&f>=c.frame+(c.leadFrames||0)&&f<c.frame+c.frames-Math.max(0,tail-6)?c.text:''
}
