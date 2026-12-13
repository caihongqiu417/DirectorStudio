import {designMusic,musicDuration,type MusicEvent,type MusicRecipe} from './index.js'

export const works=[
  {file:'water',prompt:'轻盈流动，笛子主奏，90 BPM',edit:'第二段拨弦轻一点，尾声鼓组减半'},
  {file:'thunder',prompt:'沉稳蓄势，圆号主奏，96 BPM',edit:'第二段弦乐加强，尾声鼓组轻一点'}
]
export function demoEvents(r:MusicRecipe):MusicEvent[]{
  const s=musicDuration(r)/24
  const cue=(kind:string,t:number,d:number)=>({kind,time:t*s,duration:d*s,seed:Math.round(t*443)})
  return [cue('charge',3.15,1.1),cue('release',4.25,.48),cue('flight',4.29,.47),cue('contact',4.76,.72),
    cue('charge',9.1,1.4),cue('release',10.5,.4),cue('flight',10.54,.4),cue('miss',10.94,.5),
    cue('charge',14.91,1.08),cue('release',15.99,.51),cue('flight',16.03,.50),cue('contact',16.53,.8)]
}
export const examples=()=>works.map(w=>{
  const recipe=designMusic(w.edit,designMusic(w.prompt))
  return {...w,recipe,events:demoEvents(recipe)}
})
