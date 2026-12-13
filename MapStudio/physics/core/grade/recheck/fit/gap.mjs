import {Quaternion,Vector3} from 'three'

// Minimize box signed distance along a segment of linearly varying radius.
// A convex one-dimensional function, including portions inside the box.
export function segmentGap(a,b,r,s,box){
  const q=new Quaternion(...box.rotation).normalize().invert()
  const local=p=>new Vector3(...p).sub(new Vector3(...box.position)).applyQuaternion(q)
  const p=local(a),d=local(b).sub(p),h=box.size
  const value=t=>{
    const x=Math.abs(p.x+t*d.x)-h[0]/2
    const y=Math.abs(p.y+t*d.y)-h[1]/2
    const z=Math.abs(p.z+t*d.z)-h[2]/2
    return Math.hypot(Math.max(0,x),Math.max(0,y),Math.max(0,z))+Math.min(0,Math.max(x,y,z))-r-t*(s-r)
  }
  const k=(Math.sqrt(5)-1)/2
  let lo=0,hi=1,left=1-k,right=k,l=value(left),u=value(right)
  for(let i=0;i<32;i++){
    if(l<=u){hi=right;right=left;u=l;left=hi-k*(hi-lo);l=value(left)}
    else{lo=left;left=right;l=u;right=lo+k*(hi-lo);u=value(right)}
  }
  return Math.min(l,u,value(0),value(1))
}
