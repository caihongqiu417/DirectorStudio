import type {Stereo} from './index.js'

/** Stereo PCM16 little endian, used only for audition. */
export function wav({left,right}:Stereo,rate:number){
  if(left.length!==right.length||!Number.isInteger(rate)||rate<8000||rate>192000)
    throw RangeError('请检查立体声长度和采样率')
  const bytes=new Uint8Array(44+left.length*4),d=new DataView(bytes.buffer)
  const tag=(at:number,text:string)=>bytes.set(new TextEncoder().encode(text),at)
  tag(0,'RIFF')
  d.setUint32(4,bytes.length-8,true)
  tag(8,'WAVEfmt ')
  d.setUint32(16,16,true)
  d.setUint16(20,1,true)
  d.setUint16(22,2,true)
  d.setUint32(24,rate,true)
  d.setUint32(28,rate*4,true)
  d.setUint16(32,4,true)
  d.setUint16(34,16,true)
  tag(36,'data')
  d.setUint32(40,left.length*4,true)
  for(let i=0;i<left.length;i++){
    if(!(Math.max(Math.abs(left[i]),Math.abs(right[i]))<=1))throw RangeError('仅允许有限、无过载的 PCM')
    d.setInt16(44+i*4,Math.round(left[i]*32767),true)
    d.setInt16(46+i*4,Math.round(right[i]*32767),true)
  }
  return bytes
}
