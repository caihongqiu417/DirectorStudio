// Play cached full-resolution files on the browser media clock, no frame stepping.
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join,basename} from 'node:path'
import {browser} from './check.mjs'
import assert from 'node:assert/strict'
const dir=process.env.NPC_OUT||'review'
const args=process.argv.slice(2)
const list=args.length?args:['storm-wide','storm-reverse','storm-spacing','storm','afterbell']
const {b,p}=await browser()
const reports=[]
try{
  await p.route('http://playback.local/**',route=>{
    const name=basename(route.request().url())
    if(name==='watch')return route.fulfill({contentType:'text/html',body:'<video controls width="1280" height="720"></video>'})
    if(!list.includes(name.slice(0,-4)))return route.abort()
    return route.fulfill({contentType:'video/mp4',body:readFileSync(join(dir,name))})
  })
  await p.goto('http://playback.local/watch')
  for(const id of list){
    const path=join(dir,id+'.mp4')
    if(!existsSync(path))throw Error(path+' missing')
    const playback=await p.evaluate(async id=>{
      const video=document.querySelector('video')
      video.src='/'+id+'.mp4'
      await video.play()
      const start=performance.now()
      await new Promise((resolve,reject)=>{video.onended=resolve;video.onerror=reject})
      const q=video.getVideoPlaybackQuality()
      return {id,fps:30,rate:video.playbackRate,duration:video.duration,total:q.totalVideoFrames,dropped:q.droppedVideoFrames,elapsedMs:Math.round(performance.now()-start)}
    },id)
    console.log(playback)
    assert.equal(playback.rate,1)
    reports.push(playback)
  }
  writeFileSync(join(dir,'playback.json'),JSON.stringify(reports,null,2))
}finally{await b.close()}
