import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {musicDuration,renderMusic} from './index.js'
import {examples} from './examples.js'
import {wave} from './wav.js'

const root=join(homedir(),'Documents/SkillStudioDev/contrib/music')
const rate=48000
mkdirSync(root,{recursive:true})
for(const {recipe,events,file,prompt,edit} of examples()){
  const duration=musicDuration(recipe), start=performance.now()
  const pcm=renderMusic(recipe,events,duration,rate)
  const ms=performance.now()-start
  let peak=0,sum=0
  for(const ch of [pcm.left,pcm.right])for(const x of ch){peak=Math.max(peak,Math.abs(x));sum+=x*x}
  console.log({file,prompt,edit,duration,ms,peak,rms:Math.sqrt(sum/(2*pcm.left.length)),edge:pcm.left[0]-pcm.left.at(-1)!})
  writeFileSync(join(root,file+'.wav'),wave(pcm,rate))
  writeFileSync(join(root,file+'.music.json'),JSON.stringify({recipe,events},null,2))
}
