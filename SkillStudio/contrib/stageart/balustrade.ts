import type * as T from 'three'
import {Paint,ring,tau,random,color,sin,type P} from './paint.js'

export function balustrade(){
  const b=new Paint(),rand=random(6352)
  const brass=color(0xa28153),copper=color(0x765637)
  const slate=color(0x27465a),rim=color(0x65817b)
  function brazier(p:P,angle:number,s:number){
    const at=(r:number,y:number,a:number)=>ring(a,r*s,y*s).add(p)
    const profile:[number,number,number][]=[
      [-.13,.49,0],[.12,.41,0x435966],[.2,.38,0x99a58c],[.23,.31,0xa27641],[.29,.31,0xedd289],
      [.36,.27,0x5b553d],[.74,.21,0x1f3e53],[.81,.28,0xa77b42],[.97,.48,0x315260],
      [1.02,.5,0x977342],[1.055,.48,0xdcbc73],[1.13,0,0x6c4930],
      [1.18,.15,0xb05b31],[1.38,.206,0xf59e48],[1.61,.116,0xffda91],[1.66,0,0xfbb956]
    ]
    b.turned(p,profile.map(([h,r,c])=>[h*s,r*s,c]),8,angle+Math.PI/8)
    for(let k=0;k<8;k++){
      const a=angle+tau*k/8
      const low=at(.29,.35,a),up=at(.26,.77,a)
      const mid=at(.32,.54,a)
      const d=ring(a+1.57,.074*s)
      b.quad(low,mid.clone().add(d),up,mid.sub(d),copper,brass,brass,copper)
      const root=at(.33,.94,a),heel=at(.52,1.21,a)
      const tip=at(.37,k%2?1.44:1.7,a)
      const w=ring(a+1.57,.092*s)
      b.quad(root,heel.clone().sub(w),tip,heel.add(w),slate,copper,brass,brass)
    }
  }
  // A stepped, pierced parapet. The top drops towards the open bays.
  const n=48
  for(let i=0;i<n;i++){
    const theta=(i+.5)*tau/n+.092
    const side=sin(theta)**2
    const h=.14+side*.35+rand()*.075
    const dark=color(0x193041)
    const a=theta-.494*tau/n,z=theta+.494*tau/n
    const face=(r:number,h0:number,r2:number,h1:number,low:T.Color,high:T.Color)=>{
      b.quad(ring(a,r,h0),ring(z,r,h0),ring(z,r2,h1),ring(a,r2,h1),low,low,high)
    }
    face(9.16,-.06,9.24,h,dark,slate)
    face(9.79,-.32,9.65,h,dark,slate)
    face(9.24,h,9.16,h+.051,copper,brass)
    face(9.16,h+.051,9.16,h+.118,dark,rim)
    face(9.16,h+.118,9.65,h+.118,rim,rim)
    face(9.65,h+.118,9.65,h,rim,slate)
    if(i%4===0){
      const p=ring(a,9.25)
      if(side>.46)brazier(p,a,.53+.36*side)
      else b.turned(p,[[-.1,.35,0],[h+.14,.29,0x3c5760],[h+.18,.28,0xa68a53],[h+.25,.23,0x718980],[h+.28,0,0x91a59a]],6)
    }
  }
  const wall=b.mesh('鎏金叶灯与望栏')
  wall.material.color.setRGB(.72,.75,.82)
  return wall
}
