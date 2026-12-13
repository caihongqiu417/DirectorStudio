import type {Stereo} from './types.js'
/** WAVE 16-bit PCM，左右交织。保留整段采样数量，适合循环检查。 */
export function wave(pcm:Stereo,rate:number){
  const n=pcm.left.length
  if(pcm.right.length!==n)throw Error('声道长度不一致')
  const bytes=new Uint8Array(44+n*4),h=new DataView(bytes.buffer)
  const u16=(i:number,x:number)=>h.setUint16(i,x,true)
  const u32=(i:number,x:number)=>h.setUint32(i,x,true)
  const tag=(i:number,x:string)=>bytes.set(new TextEncoder().encode(x),i)
  tag(0,'RIFF');u32(4,bytes.length-8);tag(8,'WAVEfmt ');u32(16,16);u16(20,1);u16(22,2)
  u32(24,rate);u32(28,rate*4);u16(32,4);u16(34,16);tag(36,'data');u32(40,n*4)
  const quantize=(x:number)=>Math.round(Math.max(-1,Math.min(1,x))*32767)
  for(let i=0;i<n;i++){
    u16(44+4*i,quantize(pcm.left[i]))
    u16(46+4*i,quantize(pcm.right[i]))
  }
  return bytes
}
