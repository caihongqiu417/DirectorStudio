import {zlibSync} from 'fflate'
import {rng} from '../../sdk/geometry.js'

/** A deterministic RGBA needle mask made in memory. Do not require a browser
 * or image encoder in the SDK test. White central texels also serve the bark. */
export function needles(){
  const n=256, stride=1+n*4,pixels=new Uint8Array(n*stride)
  const random=rng(3367)
  function branch(x:number,y:number,u:number,v:number,r:number,light:number){
    const steps=Math.ceil(Math.hypot(u-x,v-y)*1.6)
    for(let i=0;i<=steps;i++){
      const t=i/steps,a=x+(u-x)*t,b=y+(v-y)*t,w=r*(1-t*.76)+.52
      for(let j=Math.max(0,Math.floor(b-w));j<=Math.min(n-1,b+w);j++)
        for(let k=Math.max(0,Math.floor(a-w));k<=Math.min(n-1,a+w);k++){
          const d=Math.hypot(j-b,k-a)
          if(d>w+.4)continue
          const p=j*stride+1+k*4
          pixels[p]=pixels[p+1]=pixels[p+2]=Math.min(255,light*(.84+.31*random()))
          pixels[p+3]=Math.max(pixels[p+3],255*Math.min(1,w+.45-d))
        }
    }
  }
  branch(0,128,255,128,12,187)
  for(let k=0;k<21;k++){
    const x=k*10.6+random()*7,s=k%2?1:-1
    const length=(.78+.32*random())*114*(1-(x/250)**2)
    const dx=length*(.27+.38*random()),dy=length*s
    branch(x,128,x+dx,128+dy,4,167)
    for(let j=0;j<13;j++){
      const t=j/13,b=x+dx*t,c=128+t*dy
      const ll=length*(.13+.105*random())*(1-.61*t)
      const dd=(j%2?1:-1)*ll*.65+ll*.21,dh=ll*s*.81
      branch(b,c,b+dd,c+dh,2.3,197)
      for(let k=0;k<8;k++){
        const f=k/8,l=(random()+.65)*4.7
        branch(b+dd*f,c+dh*f,b+dd*f+l*(k%2?1:-1),c+dh*f+l*s,.96,240)
      }
    }
  }
  function chunk(label:string,data:Uint8Array){
    const result=new Uint8Array(12+data.length),view=new DataView(result.buffer)
    view.setUint32(0,data.length)
    result.set(new TextEncoder().encode(label),4)
    result.set(data,8)
    let crc=0xffffffff
    for(let i=4;i<result.length-4;i++){
      crc^=result[i]
      for(let k=0;k<8;k++)crc=crc&1?(crc>>>1)^0xedb88320:crc>>>1
    }
    view.setUint32(result.length-4,crc^0xffffffff)
    return result
  }
  const head=new Uint8Array(13),v=new DataView(head.buffer)
  v.setUint32(0,n);v.setUint32(4,n);head.set([8,6,0,0,0],8)
  return new Uint8Array([137,80,78,71,13,10,26,10,...chunk('IHDR',head),...chunk('IDAT',zlibSync(pixels)),...chunk('IEND',new Uint8Array())])
}
