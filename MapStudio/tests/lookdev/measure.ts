import type {Viewport} from '../../renderer/viewport.js'
import {unpack} from '../../renderer/surfaces.js'
import {digest} from '../../app/files.js'
import type {View} from '../../sdk/index.js'

export function meter(v:Viewport){
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!
  let mask:Uint8Array|undefined,depth:Uint8Array|undefined
  let previous:Uint8Array|undefined,ref:Uint8Array|undefined
  async function planes(view:View){
    const f=v.measure(view)
    depth=f.depth
    return {
      id:await digest(f.id.slice().buffer),
      depth:await digest(f.depth.slice().buffer),
      normals:await digest(f.normal.slice().buffer),
      keys:f.keys,
      camera:f.cameraToWorld
    }
  }
  function read(reference=false,sequence=false){
    const {width:w,height:h}=v.canvas
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    ctx.drawImage(v.canvas,0,0)
    const p=ctx.getImageData(0,0,w,h).data
    const n=p.length/4
    const y=new Uint8Array(n)
    const hist=new Uint32Array(256)
    if(reference)mask=new Uint8Array(n)
    let clip=0,white=0,black=0,shadow=0,shade=0,shadeDetail=0,pairs=0
    let sum=0,delta=0,jumps=0,versus=0,changed=0
    const bands=Array.from({length:4},()=>({count:0,sum:0,sq:0}))
    for(let i=0;i<n;i++){
      const j=i*4,r=p[j],g=p[j+1],b=p[j+2]
      const a=y[i]=Math.round(.2126*r+.7152*g+.0722*b)
      hist[a]++
      sum+=a
      if(Math.max(r,g,b)>=254)clip++
      if(Math.min(r,g,b)>=251)white++
      if(a<=12)black++
      if(sequence&&previous){
        const d=Math.abs(a-previous[i])
        delta+=d
        if(d>40)jumps++
      }
      if(!sequence&&depth){
        const z=unpack(depth,j)*.001
        const band=bands[!z?3:z<8?0:z<25?1:2]
        band.count++;band.sum+=a;band.sq+=a*a
        if(reference)mask![i]=Number(z>0&&a<48)
        if(mask![i]){
          shade+=a;shadow++
          if(i%w&&mask![i-1]){shadeDetail+=Math.abs(a-y[i-1]);pairs++}
        }
        if(!reference&&ref){
          const d=Math.abs(a-ref[i])
          versus+=d
          if(d>=2)changed++
        }
      }
    }
    if(reference)ref=y
    if(sequence)previous=y
    function percentile(q:number){
      let part=0
      return hist.findIndex(k=>(part+=k)>=q*n)
    }
    return {width:w,height:h,mean:sum/n,p05:percentile(.05),p50:percentile(.5),p95:percentile(.95),
      channelClip:clip/n,white:white/n,black:black/n,
      ...(sequence?{frameDelta:delta/n,jumps:jumps/n}:{
        referenceMAE:versus/n,changed:changed/n,
        shadePixels:shadow,shadeMean:shadow?shade/shadow:null,shadeDetail:pairs?shadeDetail/pairs:null,
        bands:bands.map(b=>b.count?{count:b.count,mean:b.sum/b.count,std:Math.sqrt(Math.max(0,b.sq/b.count-(b.sum/b.count)**2))}:null)
      })}
  }
  return {read,planes}
}
