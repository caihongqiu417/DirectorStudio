import {chromium} from 'playwright-core'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const dir=join(homedir(),'Documents/SkillStudioDev/contrib/stageart/review')
const read=async id=>JSON.parse(await readFile(join(dir,id+'.json'),'utf8'))
const ids=['old-wide','wide','old-fx','fx','film','back','top','swap','lightPose','light','heavyPose','heavy','layers','miss',
  'bloom-old-fx','bloom-fx','bloom-film','bloom-layers']
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu','--disable-background-timer-throttling']})
const report={}
try{
  const page=await browser.newPage({viewport:{width:960,height:540}})
  await page.setContent('<body style="margin:0"><video muted playsinline></video></body>')
  for(const id of ids){
    const {info,log}=await read(id)
    const movie=join(dir,id+'.mp4')
    const {streams:[track]}=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height,nb_frames,r_frame_rate','-of','json',movie],{windowsHide:true}))
    assert.equal(track.r_frame_rate,info.fps+'/1')
    assert.equal(+track.nb_frames,log.length)
    const video=await page.evaluate(async({src,fps})=>{
      const el=document.querySelector('video')
      el.src='data:video/mp4;base64,'+src
      await new Promise((r,fail)=>{el.oncanplaythrough=r;el.onerror=()=>fail(Error(el.error.message))})
      const start=performance.now()
      const done=new Promise(r=>el.onended=r)
      el.playbackRate=1
      const times=[]
      const tick=(_,frame)=>{
        times.push(Math.round(frame.mediaTime*fps))
        if(!el.ended)pending=el.requestVideoFrameCallback(tick)
      }
      let pending=el.requestVideoFrameCallback(tick)
      await el.play()
      await done
      el.cancelVideoFrameCallback(pending)
      const q=el.getVideoPlaybackQuality()
      return {duration:el.duration,seconds:(performance.now()-start)/1000,decoded:q.totalVideoFrames,
        dropped:q.droppedVideoFrames,first:times[0],last:times.at(-1)}
    },{src:(await readFile(movie)).toString('base64'),fps:info.fps})
    const overlap=log.filter(v=>v.layers>1)
    const hits=log.at(-1).contacts.map(c=>[c.target,Math.ceil(c.time*info.fps)])
    const first=hits.find(([t])=>t>1)?.[1]??49
    const seq=[0,11,18,25,37,first,first+7,first+16,first+27,first+38,log.length-21,log.length-1]
    execFileSync('ffmpeg',['-v','error','-y','-i',movie,'-vf',"select='"+seq.map(i=>'eq(n,'+i+')').join('+')+"',scale=304:170,tile=3x4",'-frames:v','1','-q:v','2',join(dir,id+'-sheet.jpg')],{windowsHide:true})
    const metrics={...video,count:log.length,hits,overlap:overlap.length?[overlap[0].i,overlap.at(-1).i]:[],seq,
      meanReadbackMs:Math.round(log.reduce((n,v)=>n+v.ms,0)/log.length)}
    report[id]=metrics
    console.log(id,metrics.count,video.seconds,video.dropped,hits)
  }
  for(const [a,b] of [['old-wide','wide'],['old-fx','fx'],['lightPose','light'],['heavyPose','heavy'],['bloom-old-fx','bloom-fx']]){
    const A=await read(a),B=await read(b)
    const normalize=p=>({eye:p.info.eye,focus:p.info.focus,fps:p.info.fps,
      log:p.log.map(({i,joints,shots,contacts})=>({i,joints,shots,contacts}))})
    assert.deepEqual(normalize(A),normalize(B))
  }
  assert.equal(report.miss.hits.length,0)
  assert.equal(report.layers.overlap.length,2)
  await writeFile(join(dir,'playback.json'),JSON.stringify(report,null,2))
}finally{await browser.close()}
