import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import {readWorld,compile,walk} from '../../sdk/index.ts'
import assert from 'node:assert/strict'

// Eye locations are replayed against the SDK walker. Ease only the eye
// height over the two small steps. Each stored frame has its actual pose.
export async function stroll(out,folder,draw,width){
  const site=compile(readWorld(JSON.parse(strFromU8(unzipSync(readFileSync(join(out,'scene.zaojing')))['world.json']))))
  const fps=16,frames=[]
  function plan(count,section,evalShot){
    let feet,eye
    for(let i=0;i<count;i++){
      const t=i/(count-1)
      const [x,z,height,target,fov]=evalShot(t)
      feet=feet?walk(site,feet,x-feet[0],z-feet[2]):[x,site.ground.floor([x,z],0,.48),z]
      assert(Math.hypot(x-feet[0],z-feet[2])<.002,'镜头路线受阻 '+[x,z])
      eye=eye===undefined?feet[1]:eye+(feet[1]-eye)*.28
      frames.push({section,feet,view:{eye:[x,eye+height,z],target,fov,aspect:16/9},seconds:frames.length/fps})
    }
  }
  plan(36,'沿水散步',t=>[-16.4+t*3.61,9,1.69,[3,1.71,9.18],61])
  plan(96,'从院门进屋',t=>[-6+.465*(1-Math.min(1,t*2.8)),8.97-t*10.33,1.65,
    [-6+1.017*Math.sin(Math.PI*t),1.566,-3.82],65])
  plan(32,'走近小桌',t=>[-3.99+.91*t,6.41-.15*Math.sin(t*Math.PI),1.55,[-3.175,.95,4.64],43])
  writeFileSync(join(out,'walk.json'),JSON.stringify({fps,width,frames}))
  const start=Date.now()
  for(let i=0;i<frames.length;i++){
    const f=frames[i]
    await draw(String(i).padStart(4,'0'),i?null:'scene',0,width,f.view,f.seconds)
  }
  const duration=(Date.now()-start)/1000
  writeFileSync(join(out,'walk.json'),JSON.stringify({fps,width,duration,frames}))
  const ff=(...args)=>execFileSync('ffmpeg',['-v','error','-y','-threads','3',...args],{cwd:folder,windowsHide:true})
  ff('-framerate',String(fps),'-i','%04d.jpg','-frames:v',String(frames.length),'-c:v','libx264','-threads','3',
    '-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-movflags','faststart','../walk.mp4')
  ff('-i','../walk.mp4','-vf','fps=2,scale=390:-2,tile=3x7','-frames:v','1','-q:v','3','../walk-grid.jpg')
}
