import { dist2, lerp, mid, rng, segmentT, type Curve, type XZ } from '../sdk/index.js'

/** Reference scan retained in test code to verify every projection and tie. */
export function linear(curve:Curve,p:XZ){
  let min=Infinity,length=0
  for(let i=1;i<curve.points.length;i++){
    const a=curve.points[i-1],b=curve.points[i],u=segmentT(p,a,b)
    const d=dist2(p,mid(a,b,u))
    if(d<min){min=d;length=lerp(curve.lengths[i-1],curve.lengths[i],u)}
  }
  return {distance:Math.sqrt(min),t:length/curve.length}
}
export function queries(c:Curve,count:number):XZ[]{
  const rand=rng('nearest')
  return Array.from({length:count},(_,i)=>i%2?c.at(rand(),(rand()-.5)*50).point:[(rand()-.5)*c.length,(rand()-.5)*c.length])
}
