import * as T from 'three'

/** Orientation of the bright lobe of a linear lat-long sky. Measure the
 * upper hemisphere only. Pixel rows in HDRLoader's data precede flipY. */
export function skyLobe(texture:T.DataTexture) {
  const {width:w,height:h,data}=texture.image
  if(!data)throw Error('天空纹理尚未就绪')
  const read=texture.type===T.HalfFloatType ? T.DataUtils.fromHalfFloat : (n:number)=>n
  // Sample roughly 512 columns. A weighted centroid rejects isolated hot pixels.
  const stride=Math.max(1,Math.floor(w/512))
  const samples:number[]=[]
  let sum=0,area=0
  for(let y=0;y<h/2;y+=stride){
    const row=texture.flipY?y:h-1-y
    const weight=Math.sin(Math.PI*(y+.5)/h)
    for(let x=0;x<w;x+=stride){
      const i=4*(row*w+x)
      const l=.2126*read(data[i])+.7152*read(data[i+1])+.0722*read(data[i+2])
      if(!Number.isFinite(l))continue
      sum+=weight*l
      area+=weight
      samples.push(l,x,weight)
    }
  }
  const mean=area?sum/area:0
  let dx=0,dz=0,total=0
  for(let i=0;i<samples.length;i+=3){
    const a=(samples[i+1]+.5)/w*2*Math.PI-Math.PI
    const weight=Math.max(0,Math.min(samples[i],mean*32)-mean*3)**2*samples[i+2]
    dx+=Math.cos(a)*weight
    dz+=Math.sin(a)*weight
    total+=weight
  }
  const coherence=total?Math.hypot(dx,dz)/total:0
  return {mean,azimuth:coherence>.5?Math.atan2(dx,dz):null,coherence}
}
const lobes=new WeakMap<T.DataTexture,ReturnType<typeof skyLobe>>()
export function measureSky(texture:T.DataTexture) {
  if(!lobes.has(texture))lobes.set(texture,skyLobe(texture))
  return lobes.get(texture)!
}
