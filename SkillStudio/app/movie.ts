import {AudioBufferSource,BufferTarget,CanvasSource,Output,Mp4OutputFormat,WebMOutputFormat,canEncodeAudio,canEncodeVideo} from 'mediabunny'
import type {View,ViewInput} from './view.js'
import {playCues} from './audio.js'
import {download} from './files.js'

/** 编码时间由作品帧号产生，机器掉帧仅延长等待时间。 */
import {renderTrack} from './soundtrack.js'
export async function record(view:View,state:ViewInput,count:number,progress:(n:number)=>void,signal:AbortSignal){
  const s=state.skill
  if(!s)return
  if(view.actors.size!==state.project.actors.length)throw Error('请等角色载入后再录像。')
  const {fps}=state.project
  const surface=document.createElement('canvas')
  const ratio=Math.min(1,1920/view.canvas.width,1080/view.canvas.height)
  surface.width=Math.floor(view.canvas.width*ratio/2)*2;surface.height=Math.floor(view.canvas.height*ratio/2)*2
  const ctx=surface.getContext('2d',{alpha:false})!
  const videoOptions={width:surface.width,height:surface.height,frameRate:fps,bitrate:8_000_000}
  const score=state.project.soundtrack
  const audioOptions={sampleRate:48000,numberOfChannels:score?2:1,bitrate:128_000}
  const mp4=await canEncodeVideo('avc',videoOptions)&&await canEncodeAudio('aac',audioOptions)
  if(!mp4&&!(await canEncodeVideo('vp9',videoOptions)&&await canEncodeAudio('opus',audioOptions)))throw Error('这台设备未提供可用的视频编码器。')
  const video=new CanvasSource(surface,{codec:mp4?'avc':'vp9',bitrate:videoOptions.bitrate})
  const audio=new AudioBufferSource({codec:mp4?'aac':'opus',bitrate:audioOptions.bitrate})
  const output=new Output({format:mp4?new Mp4OutputFormat():new WebMOutputFormat(),target:new BufferTarget()})
  output.addVideoTrack(video,{frameRate:fps});output.addAudioTrack(audio)
  const mix=new OfflineAudioContext(audioOptions.numberOfChannels,Math.ceil((count+1)*48000/fps),48000)
  const width=view.canvas.width,height=view.canvas.height
  await output.start()
  try{
    for(let i=0;i<=count;i++){
      signal.throwIfAborted()
      if(width!==view.canvas.width||height!==view.canvas.height)throw Error('录像时窗口尺寸改变，请重新录像。')
      const t=i/fps
      const frame=view.draw({...state,time:t,highlight:undefined,drawPath:false,offset:0},true)
      if(!i&&score&&view.sequence){
        const src=mix.createBufferSource()
        src.buffer=renderTrack(mix,score,view.sequence,view.sequence.span)
        src.connect(mix.destination);src.start()
      }
      if(i&&!score){
        if(view.sequence){for(const {cast,time,frame:local} of view.layers)if(!cast.behavior)playCues(mix,mix.destination,cast.skill,local,Math.max(0,time-1/fps),time,t)}
        else playCues(mix,mix.destination,s,frame,(i-1)/fps,t,t)
      }
      ctx.drawImage(view.canvas,0,0,surface.width,surface.height)
      await video.add(t,1/fps)
      if(i%5===0){progress(Math.floor(i/count*100));await new Promise(r=>setTimeout(r,0))}
    }
    video.close()
    await audio.add(await mix.startRendering());audio.close()
    await output.finalize()
    signal.throwIfAborted()
    download(s.name+(mp4?'.mp4':'.webm'),output.target.buffer!)
  }catch(e){
    if(output.state==='started')await output.cancel().catch(()=>{})
    throw e
  }finally{view.draw(state,true)}
}
