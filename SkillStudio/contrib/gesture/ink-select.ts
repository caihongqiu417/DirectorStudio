import {containsPoint,type PlanePoint} from '../brush/contours'
function distance(p:PlanePoint,a:PlanePoint,b:PlanePoint){
  const x=b[0]-a[0],y=b[1]-a[1]
  const u=Math.min(1,Math.max(0,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y||1)))
  return Math.hypot(p[0]-a[0]-x*u,p[1]-a[1]-y*u)
}
function side(a:PlanePoint,b:PlanePoint,p:PlanePoint){
  return (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])
}
export function inkHit(gesture:PlanePoint[],outline:PlanePoint[],closed:boolean){
  if(!gesture.length||outline.length<2)return false
  const click=gesture.length<3
  if(closed&&gesture.some(p=>containsPoint(outline,p)))return true
  if(!click&&outline.some(p=>containsPoint(gesture,p)))return true
  for(let i=0;i<(closed?outline.length:outline.length-1);i++){
    const a=outline[i],b=outline[(i+1)%outline.length]
    if(click){if(distance(gesture[0],a,b)<8)return true;continue}
    for(let j=0;j<gesture.length;j++){
      const c=gesture[j],d=gesture[(j+1)%gesture.length]
      if(distance(c,a,b)<1||side(a,b,c)*side(a,b,d)<0&&side(c,d,a)*side(c,d,b)<0)return true
    }
  }
  return false
}
