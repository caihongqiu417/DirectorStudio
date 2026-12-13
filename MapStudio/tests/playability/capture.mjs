import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdtemp,writeFile} from 'node:fs/promises'
import {basename,join} from 'node:path'

const fps=20,width=1440,height=900
const now=()=>Date.now()/1000

/** Capture just this Chromium page. Call stop before closing its context.
 * Keep the original JPEGs and swap times so the timing can be audited. */
export async function capture(page,folder){
  const size=page.viewportSize()
  if(size?.width!==width||size?.height!==height)throw Error('请使用 1440 × 900 视口和 1 倍像素密度。')
  if(['video.json','session.mp4'].some(name=>existsSync(join(folder,name))))
    throw Error('录制文件已存在，请改用新目录。')
  const cache=await mkdtemp(join(folder,'frames-'))
  const client=await page.context().newCDPSession(page)
  const frames=[],pending=new Set()
  let error,stopped=false
  function receive({data,metadata,sessionId}){
    void client.send('Page.screencastFrameAck',{sessionId}).catch(e=>{if(!stopped)error=e})
    if(!Number.isFinite(metadata.timestamp)){
      error=Error('浏览器缺少画面时间戳。')
      return
    }
    const file=String(frames.length).padStart(6,'0')+'.jpg'
    frames.push({file,t:metadata.timestamp})
    const job=writeFile(join(cache,file),Buffer.from(data,'base64'))
      .catch(e=>{error=e}).finally(()=>pending.delete(job))
    pending.add(job)
  }
  client.on('Page.screencastFrame',receive)
  const start=now()
  try{
    await client.send('Page.startScreencast',{format:'jpeg',quality:94,everyNthFrame:1})
  }catch(e){
    await client.detach()
    throw e
  }
  return async function stop(){
    if(stopped)throw Error('已经停止录制。')
    const end=now()
    stopped=true
    try{
      await client.send('Page.stopScreencast')
    }finally{
      client.off('Page.screencastFrame',receive)
      await Promise.all(pending)
      await client.detach()
    }
    if(error)throw error
    const ordered=frames.filter(f=>f.t<=end).sort((a,b)=>a.t-b.t)
    if(!ordered.length||end<=start)throw Error('未收到录制时段内的浏览器画面。')
    const durationSeconds=end-start,encodedFrames=Math.max(1,Math.round(durationSeconds*fps))
    // Sample absolute instants. Frame delivery can be out of order and
    // Chromium emits no frames for long static pauses. Hold through stop.
    let i=0
    const playlist=Array.from({length:encodedFrames},(_,tick)=>{
      const t=start+tick/fps
      while(i+1<ordered.length&&ordered[i+1].t<=t)i++
      return 'file '+ordered[i].file
    })
    await writeFile(join(cache,'frames.txt'),playlist.join('\n')+'\n')
    const options={cwd:cache,windowsHide:true,encoding:'utf8'}
    execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-n','-threads','2',
      '-r',String(fps),'-f','concat','-safe','1','-i','frames.txt','-an','-pix_fmt','yuv420p',
      '-c:v','libx264','-threads','2','-preset','veryfast','-crf','17','-movflags','+faststart','../session.mp4'],options)
    const [stream]=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0',
      '-show_entries','stream=width,height,nb_frames,avg_frame_rate,duration','-of','json','../session.mp4'],options)).streams
    if(stream.width!==width||stream.height!==height||Number(stream.nb_frames)!==encodedFrames||
      stream.avg_frame_rate!==fps+'/1'||Math.abs(Number(stream.duration)-encodedFrames/fps)>.001)
      throw Error('录制尺寸、帧数或时长不符。'+JSON.stringify(stream))
    const stats={width,height,start,end,durationSeconds,sourceFrames:ordered.length,
      sourceHz:ordered.length/durationSeconds,fps,encodedFrames,encodedSeconds:Number(stream.duration),
      cache:basename(cache),frames:ordered}
    await writeFile(join(folder,'video.json'),JSON.stringify(stats,null,2),{flag:'wx'})
    return stats
  }
}
