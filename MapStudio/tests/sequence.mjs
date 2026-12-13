import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {zipSync} from 'fflate'
import {start,base,reports} from './driver.mjs'

const source=await readFile(process.argv[2])
const {browser,page,errors}=await start(...process.env.VIDEO_MONITOR==='1'?[512,288]:[480,270])
const files={}
async function keep(name,bytes){
  files[name]=bytes
  await writeFile(join(reports,name),bytes)
}
const json=value=>Buffer.from(JSON.stringify(value,null,2))
try{
  await page.goto(base+'/sequence.html')
  await page.waitForFunction(()=>!!window.sequence)
  const project=await page.evaluate(data=>window.sequence.load(data),source.toString('base64'))
  // Workshop test track. External tracks are arrays of {view,time}, SI units.
  const defaultTrack=()=>Array.from({length:72},(_,i)=>{
    const f=i<24?i/23:(i<48?i-24:71-i)/23
    const eye=i<24?[Math.sin(f*Math.PI*2)*16,5+f*3,Math.cos(f*Math.PI*2)*16-4]:[0,1.92,8-f*18]
    const target=i<24?[0,2.6,-4]:[0,1.92,eye[2]-4]
    return {time:i/6,view:{eye,target,fov:54,aspect:480/270}}
  })
  const track=process.argv[3]?JSON.parse(await readFile(process.argv[3],'utf8')):defaultTrack()
  const started=performance.now()
  let keys
  for(const [i,t] of track.entries()){
    const r=await page.evaluate(t=>window.sequence.frame(t),t)
    if(!keys)keys=r.keys
    assert.deepEqual(r.keys,keys)
    const folder='frames/'+String(i).padStart(4,'0')+'/'
    await mkdir(join(reports,folder),{recursive:true})
    await keep(folder+'camera.json',json(r.camera))
    for(const [name,data] of Object.entries(r.planes))await keep(folder+name+'.png',Buffer.from(data,'base64'))
    if(i%12===11)console.log(i+1,'frames')
  }
  assert.deepEqual(errors,[])
  await keep('sequence.json',json({format:'zaojing/reference@1',world:project.id,sha256:createHash('sha256').update(source).digest('hex'),
    track,keys,planes:{depth:'-viewZ mm RGB24 little endian',normal:'view space XYZ mapped -1..1 to RGB8',id:'RGB24 little endian 0 background 1 terrain 2 global water, else keys[id]'},
    matrices:'column-major WebGL, top-left pixels',offlineSeconds:(performance.now()-started)/1000}))
  await writeFile(join(reports,'reference.zip'),zipSync(files,{level:0}))
}finally{await browser.close()}
for(const pass of ['block','surface','beauty']){
  const track=JSON.parse(files['sequence.json']).track
  const input=track.map(({time},i)=>'file frames/'+String(i).padStart(4,'0')+'/'+pass+'.png\noption framerate 1000\nduration '+((track[i+1]?.time??time+1/6)-time).toFixed(6)).join('\n')
  await writeFile(join(reports,pass+'.txt'),input+'\nfile frames/'+String(track.length-1).padStart(4,'0')+'/'+pass+'.png\noption framerate 1000\n')
  execFileSync('ffmpeg',['-y','-loglevel','error','-safe','0','-f','concat','-i',pass+'.txt','-vf','fps=30,format=yuv420p','-crf','16',pass+'.mp4'],{cwd:reports,windowsHide:true})
}
