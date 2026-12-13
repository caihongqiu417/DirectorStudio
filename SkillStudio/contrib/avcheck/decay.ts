/** Last 10 ms RMS window above one percent of the clip's maximum window RMS (-40 dB). */
export function audibleEnd(pcm:Float32Array,rate:number):number{
  const window=Math.max(1,Math.round(rate*.01)), power:number[]=[]
  let peak=0
  for(let i=0;i<pcm.length;i+=window){
    let energy=0
    const end=Math.min(i+window,pcm.length)
    for(let j=i;j<end;j++)energy+=pcm[j]*pcm[j]
    const rms=Math.sqrt(energy/(end-i))
    power.push(rms);peak=Math.max(peak,rms)
  }
  if(!peak)return 0
  const index=power.findLastIndex(v=>v>=peak*.01)
  return Math.min((index+1)*window,pcm.length)/rate
}
