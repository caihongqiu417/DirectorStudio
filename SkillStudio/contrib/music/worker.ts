import {previewBuffers,type Request} from './timeline.js'
self.onmessage=({data}:{data:Request})=>{
  try{
    const pcm=previewBuffers(data)
    self.postMessage(pcm,{transfer:[pcm.left.buffer,pcm.right.buffer,pcm.music.left.buffer,pcm.music.right.buffer,pcm.sfx.left.buffer,pcm.sfx.right.buffer]})
  }catch(error){
    self.postMessage({error:String(error)})
  }
}
