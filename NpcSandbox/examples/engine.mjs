// 复制到自己的游戏时，在引擎的 update 中用音频已播放秒数调用 stage.tick。
import {readFile} from 'node:fs/promises'
import {Stage} from '../sdk/stage.mjs'
const take=JSON.parse(await readFile(new URL('letter.take.json',import.meta.url)))
const abilities=new Map([['tide-pulse',({actor,target},offset)=>console.log('交给宿主判定',actor,target,offset)]])
const stage=new Stage({
  start(t){
    for(const c of t.cues)if(c.action==='skill'&&!abilities.has(c.skill))throw Error('未绑定技能 '+c.skill)
    console.log('整段已载入',t.frames/t.fps,'秒')
  },
  cue(c,lateFrames){
    console.log(stage.frame,c.actor,c.action,c.text)
    if(c.action==='skill')abilities.get(c.skill)(c,lateFrames/take.fps)
  },
  stop(){console.log('清除动作和声音')},
  finish(){console.log('播放完毕')}
})
await stage.replace(async()=>take)
for(let frame=0;frame<=take.frames;frame++)stage.tick(frame/take.fps)
