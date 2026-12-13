import {Output,BufferTarget,WebMOutputFormat,Mp4OutputFormat,CanvasSource,AudioBufferSource,canEncodeAudio,canEncodeVideo} from '/node_modules/mediabunny/dist/bundles/mediabunny.min.mjs'
import {mix} from './audio.mjs'
import {subtitleAt} from '/sdk/rhythm.mjs'

// 画布、音频与字幕全都使用作品时间。机器负载只改变导出耗时，不会改变镜头时长。
export async function renderMovie(take,draw,canvas,view,progress,signal,preferMp4=true){
  // Some desktop AAC encoders accept 48 kHz but reject 24 kHz. Resample the
  // final mix once, keeping the original sample clock in the editable take.
  const mp4=preferMp4&&!!document.createElement('video').canPlayType('video/mp4; codecs="avc1.4D401F, mp4a.40.2"')&&
    await canEncodeAudio('aac',{numberOfChannels:1,sampleRate:48000,bitrate:96000}).catch(()=>false)&&
    await canEncodeVideo('avc',{width:canvas.width,height:canvas.height,bitrate:6500000}).catch(()=>false)
  const output=new Output({format:mp4?new Mp4OutputFormat({fastStart:'in-memory'}):new WebMOutputFormat(),target:new BufferTarget()})
  const page=document.createElement('canvas')
  page.width=canvas.width;page.height=canvas.height
  const ctx=page.getContext('2d',{alpha:false})
  const video=new CanvasSource(page,{codec:mp4?'avc':'vp9',bitrate:mp4?6500000:5500000,keyFrameInterval:2})
  const audio=new AudioBufferSource({codec:mp4?'aac':'opus',bitrate:96000})
  output.addVideoTrack(video,{frameRate:take.fps})
  output.addAudioTrack(audio)
  const sound=mix(take)
  let data=new AudioBuffer({sampleRate:24000,length:sound.length,numberOfChannels:1})
  data.copyToChannel(sound,0)
  try{
    if(mp4){
      const conversion=new OfflineAudioContext(1,sound.length*2,48000)
      const source=conversion.createBufferSource()
      source.buffer=data;source.connect(conversion.destination);source.start()
      data=await conversion.startRendering()
    }
    signal.throwIfAborted()
    await output.start()
    await audio.add(data)
    audio.close()
    for(let i=0;i<take.frames;i++){
      signal.throwIfAborted()
      const cue=take.cues[draw(take,i,view)]
      ctx.drawImage(canvas,0,0)
      if(subtitleAt(cue,i)){
        ctx.save()
        const name=take.cast.find(c=>c.id===cue.actor).name
        if(take.cast.length>2){
          const fade=ctx.createLinearGradient(0,page.height-138,0,page.height)
          fade.addColorStop(0,'rgba(5,8,15,0)')
          fade.addColorStop(1,'rgba(5,8,15,.68)')
          ctx.fillStyle=fade
          ctx.fillRect(0,page.height-138,page.width,138)
        }
        ctx.font='bold 28px "Microsoft YaHei",sans-serif'
        ctx.shadowColor='#000';ctx.shadowBlur=7;ctx.fillStyle='#fff'
        ctx.textAlign='center'
        const line=name+'　'+cue.text
        const count=Math.max(1,Math.ceil(line.length/35))
        if(take.cast.length>2&&count===1){
          ctx.textAlign='left'
          const left=(page.width-ctx.measureText(line).width)/2
          ctx.fillStyle='#ffe1ae'
          ctx.fillText(name,left,page.height-38)
          ctx.fillStyle='#fff'
          ctx.fillText(cue.text,left+ctx.measureText(name+'　').width,page.height-38)
        }else for(let k=0;k<count;k++)ctx.fillText(line.slice(k*35,(k+1)*35),page.width/2,page.height-38-(count-k-1)*36,page.width*.92)
        ctx.restore()
      }
      await video.add(i/take.fps,1/take.fps)
      if(i%6===0){progress(i+1);await new Promise(resolve=>setTimeout(resolve,0))}
    }
    video.close()
    await output.finalize()
    return new Blob([output.target.buffer],{type:mp4?'video/mp4':'video/webm'})
  }catch(e){
    await output.cancel().catch(()=>{})
    if(mp4&&!signal.aborted)return renderMovie(take,draw,canvas,view,progress,signal,false)
    throw e
  }
}
