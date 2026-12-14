// Stream camera-space triangles through a two-sided, 2x supersampled CPU z-buffer.
import {writeSync} from 'node:fs'
const light=[-.42,-.68,.6]
const palette=[
  [49,73,87],[60,88,104],[224,155,79],[86,191,188],[132,173,214],
  [250,205,146],[245,228,197],[124,207,233],[255,151,117],[242,228,192]
]
const buffers=new Map()
function render(w,h,xyz,faces,shadows){
  const W=2*w,H=2*h,size=W*H
  if(!buffers.has(size))buffers.set(size,{rgb:new Uint8ClampedArray(3*size),z:new Float32Array(size),result:Buffer.alloc(3*size/4)})
  const {rgb,z,result}=buffers.get(size)
  z.fill(-1e6)
  for(let y=0;y<H;y++){
    const f=y/H
    for(let i=y*W;i<(y+1)*W;i++){
      rgb[i*3]=15+25*f;rgb[i*3+1]=29+35*f;rgb[i*3+2]=46+38*f
    }
  }
  function shadow(cx,cy,rx,ry){
    for(let y=Math.max(0,Math.ceil(cy-ry));y<=Math.min(H-1,cy+ry);y++)for(let x=Math.max(0,Math.ceil(cx-rx));x<=Math.min(W-1,cx+rx);x++){
      const d=1-((x-cx)/rx)**2-((y-cy)/ry)**2,i=y*W+x
      if(d<=0||z[i]<-1e5)continue
      const f=1-.58*d*d
      for(let c=i*3;c<i*3+3;c++)rgb[c]*=f
    }
  }
  let ground=true
  for(let j=0;j<faces.length;j+=4){
    const a=3*faces[j],b=3*faces[j+1],c=3*faces[j+2],id=faces[j+3]
    if(ground&&id>1){
      for(let k=0;k<shadows.length;k+=4)shadow(shadows[k],shadows[k+1],shadows[k+2],shadows[k+3])
      ground=false
    }
    const ax=xyz[a],ay=xyz[a+1],az=xyz[a+2]
    const minX=Math.max(0,Math.ceil(Math.min(ax,xyz[b],xyz[c])))
    const maxX=Math.min(W-1,Math.floor(Math.max(ax,xyz[b],xyz[c])))
    if(maxX<minX)continue
    const minY=Math.max(0,Math.ceil(Math.min(ay,xyz[b+1],xyz[c+1])))
    const maxY=Math.min(H-1,Math.floor(Math.max(ay,xyz[b+1],xyz[c+1])))
    if(maxY<minY)continue
    const u=xyz[b]-ax,v=xyz[b+1]-ay,l=xyz[b+2]-az
    const p=xyz[c]-ax,q=xyz[c+1]-ay,m=xyz[c+2]-az
    const cross=u*q-v*p
    if(Math.abs(cross)<.00001)continue
    const nx=v*m-l*q,ny=l*p-u*m,s=Math.sign(cross)/Math.sqrt(nx*nx+ny*ny+cross*cross)
    const diffuse=Math.max(0,(light[0]*nx+light[1]*ny+light[2]*cross)*s)
    const flux=.50+.58*diffuse,rim=20*(1-cross*s)**2
    const color=palette[id],red=color[0]*flux+rim,green=color[1]*flux+rim*1.3,blue=color[2]*flux+rim*1.55
    for(let y=minY;y<=maxY;y++){
      const m1=(y-ay)*p,m2=(y-ay)*u
      for(let x=minX;x<=maxX;x++){
        const i=((x-ax)*q-m1)/cross
        if(i<0)continue
        const k=(m2-(x-ax)*v)/cross
        if(k<0||i+k>1)continue
        const d=az+i*l+k*m,index=y*W+x
        if(d<=z[index])continue
        z[index]=d
        rgb[index*3]=red;rgb[index*3+1]=green;rgb[index*3+2]=blue
      }
    }
  }
  for(let y=0,k=0;y<H;y+=2)for(let x=0;x<W;x+=2)for(let c=0;c<3;c++){
    const i=3*(y*W+x)+c
    result[k++]=(rgb[i]+rgb[i+3]+rgb[i+W*3]+rgb[i+W*3+3]+2)>>2
  }
  let written=0
  while(written<result.length)written+=writeSync(1,result,written,result.length-written)
}

let packet=Buffer.alloc(0),faces
for await(const chunk of process.stdin){
  packet=Buffer.concat([packet,chunk])
  while(packet.length>=20){
    const [w,h,n,t,s]=new Int32Array(packet.buffer,packet.byteOffset,5)
    const bytes=20+4*(3*n+4*t+4*s)
    if(packet.length<bytes)break
    const offset=packet.byteOffset+20
    const xyz=new Float32Array(packet.buffer,offset,3*n)
    if(t)faces=new Int32Array(packet.buffer,offset+12*n,4*t)
    render(w,h,xyz,faces,new Float32Array(packet.buffer,offset+12*n+16*t,4*s))
    packet=packet.subarray(bytes)
  }
}
if(packet.length)throw Error('不完整的画面数据')
