import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'

/** CDP screencast timestamps preserve variable frame times, including waits
 * for model loads. The MP4 repeats held frames at 30 Hz, never time-lapses. */
export async function record(page,root,name){
  const dir=join(root,name+'-frames')
  await mkdir(dir,{recursive:true})
  const client=await page.context().newCDPSession(page)
  const frames=[],writes=new Set()
  let error
  client.on('Page.screencastFrame',({metadata,data,sessionId})=>{
    const file=String(frames.length).padStart(6,'0')+'.jpg'
    frames.push({file,t:metadata.timestamp})
    const job=writeFile(join(dir,file),Buffer.from(data,'base64')).catch(e=>{error=e}).finally(()=>writes.delete(job))
    writes.add(job)
    void client.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
  })
  await client.send('Page.startScreencast',{format:'jpeg',quality:91,everyNthFrame:1})
  return async()=>{
    const end=Date.now()/1000
    await client.send('Page.stopScreencast')
    await Promise.all(writes)
    if(error)throw error
    if(!frames.length)throw Error('未收到屏幕帧')
    await encode(root,name,frames,end)
  }
}

export async function encode(root,name,frames,end){
  const dir=join(root,name+'-frames')
  // CDP can deliver JPEGs out of timestamp order. Quantize absolute times,
  // not individual durations, so thousands of sub-frame errors cannot add up.
  const ordered=frames.filter(f=>f.t<=end).sort((a,b)=>a.t-b.t)
  if(!ordered.length)throw Error('录屏时间与浏览器时钟不一致。')
  const start=ordered[0].t,duration=end-start
  const ms=t=>Math.round((t-start)*1000)
  const input=ordered.map(({file,t},i)=>{
    const length=ms(ordered[i+1]?.t??end)-ms(t)
    return length>0?'file '+file+'\noption framerate 1000\nduration '+(length/1000).toFixed(3):''
  }).filter(Boolean).join('\n')
  await writeFile(join(dir,'frames.txt'),input+'\nfile '+ordered.at(-1).file+'\noption framerate 1000\n')
  await writeFile(join(root,name+'-time.json'),JSON.stringify({duration,frames:ordered,sourceHz:ordered.length/duration}))
  console.log(name,frames.length,'frames',duration.toFixed(2),'seconds')
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-safe','0','-f','concat','-i','frames.txt','-vf','fps=30,format=yuv420p','-frames:v',String(Math.round(duration*30)),'-c:v','libx264','-threads','4','-preset','veryfast','-crf','17','-movflags','+faststart','../'+name+'.mp4'],{cwd:dir,windowsHide:true})
}
