// Decode the recorded UI, independently of the save and the editor process.
// Match a low-res luma thumbnail to the screenshot around each observed event.
import {spawn,execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
const fast=process.argv.includes('--offline')
const opts={windowsHide:true}
const vf=['-vf','scale=160:96:flags=area,format=gray','-threads','1','-f','rawvideo','-']
const pixels=160*96
const args=['-nostdin','-loglevel','error','-threads','1']
function distance(a,b){
  let sum=0
  for(let i=0;i<pixels;i++)sum+=Math.abs(a[i]-b[i])
  return sum/pixels
}
async function review(dir){
  const path=s=>join(dir,s)
  const meta=JSON.parse(readFileSync(path('play-time.json'),'utf8'))
  const events=readFileSync(path('events.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse)
  const stamp=at=>at/1000-meta.frames[0].t
  const shots=events.filter(e=>e.kind==='shot').map(s=>{
    const pic=execFileSync('ffmpeg',[...args,'-i',path(s.name+'.jpg'),...vf],opts)
    assert.equal(pic.length,pixels)
    const match=events.find(e=>e.name===s.name&&e.kind==='result')
    const lower=match?.at??events.findLast(e=>e.at<s.at&&e.kind==='step')?.at??s.at-3000
    return {name:s.name,start:Math.max(0,stamp(lower)-.1),stop:stamp(s.at)+.15,pic,min:Infinity,frame:null,first:null}
  })
  const movie=path('play.mp4')
  let probe
  for(let attempt=0;!probe;attempt++){
    try{
      probe=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height,r_frame_rate,duration,nb_frames','-of','json',movie],{...opts,stdio:'pipe'})).streams[0]
      assert(probe)
    }catch(e){
      if(attempt>=20)throw e
      await wait(3000)
    }
  }
  assert.equal(probe.r_frame_rate,'30/1')
  assert(Math.abs(Number(probe.duration)-meta.duration)<.08)
  const started=Date.now()
  const player=spawn('ffmpeg',[...args,...(fast?[]:['-re']),'-i',movie,...vf],{...opts,stdio:['ignore','pipe','inherit']})
  const end=new Promise((resolve,reject)=>{player.on('error',reject);player.on('exit',resolve)})
  let n=0,pending=Buffer.alloc(0)
  for await(const bytes of player.stdout){
    const data=Buffer.concat([pending,bytes])
    let off=0
    while(data.length-off>=pixels){
      const sec=n/30
      for(const target of shots){
        if(sec<target.start||sec>target.stop)continue
        const d=distance(target.pic,data.subarray(off,off+pixels))
        if(d<target.min){target.min=d;target.frame=n}
        if(d<=2&&target.first==null)target.first=n
      }
      n++;off+=pixels
    }
    pending=data.subarray(off)
  }
  assert.equal(await end,0)
  assert.equal(n,Number(probe.nb_frames))
  const result={probe,decoded:n,clock:fast?'offline':'1x',wallSeconds:(Date.now()-started)/1000,sourceHz:meta.sourceHz,
    frames:shots.map(({pic,...rest})=>rest)}
  writeFileSync(path('replay.json'),JSON.stringify(result,null,2))
  console.log(dir,n,result.wallSeconds,shots.filter(s=>s.first==null).map(s=>s.name))
}
for(const dir of process.argv.slice(2).filter(d=>d!=='--offline'))await review(dir)
