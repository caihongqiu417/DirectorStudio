import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { draw,width,height } from './view.mjs'
import { reviewFolder } from './record.mjs'
import { skinActor } from './skin/index.mjs'

const dir=reviewFolder()
const font='C:/Windows/Fonts/consola.ttf'
async function encode(take,view,skinned) {
  const track=JSON.parse(readFileSync(join(dir,take+'-track.json'),'utf8'))
  const name=take+'-'+view
  const title=name.toUpperCase().replaceAll('-','   /   ')+'    '+track.fps+' FPS    F%{n}'
  const filters=existsSync(font) ? ['-vf',
    "drawtext=fontfile='C\\:/Windows/Fonts/consola.ttf':text='"+title+"':fontsize=15:fontcolor=0xdedfe8:x=18:y=12"] : []
  const process=spawn('ffmpeg',['-loglevel','error','-nostdin','-y','-filter_threads','1',
    '-threads','1','-f','rawvideo','-pix_fmt','rgb24','-s',width+'x'+height,
    '-framerate',String(track.fps),'-i','pipe:0',...filters,'-c:v','libx264','-threads','1',
    '-crf','16','-preset','veryfast','-pix_fmt','yuv420p','-movflags','+faststart',name+'.mp4'],
    {cwd:dir,windowsHide:true,stdio:['pipe','ignore','inherit']})
  const done=once(process,'close')
  for (let i=0;i<track.frames.length;i++) {
    if (!process.stdin.write(draw(track,i,view,skinned?skinActor:null))) await once(process.stdin,'drain')
  }
  process.stdin.end()
  if ((await done)[0]!==0) throw new Error(name)
  console.log(name,track.frames.length)
}

const stage=process.argv.includes('--stage')
const variants=process.argv.slice(2).filter(v=>v!=='--stage')
for (const version of variants.length?variants:stage?['original','disabled','edited']:['original','preview','coarse']) {
  if (!['original','preview','coarse','undo','custom','disabled','edited'].includes(version)) throw new Error('invalid version')
  for (const type of (stage?['layers','lift','panel','line']:['panel','line'])) {
    if (!existsSync(join(dir,version+'-'+type+'-track.json'))) continue
    for (const view of (stage && version!=='original'?['front']:version==='coarse'?['front','back']:['front','back','move'])) {
      await encode(version+'-'+type,view,stage)
    }
  }
}
