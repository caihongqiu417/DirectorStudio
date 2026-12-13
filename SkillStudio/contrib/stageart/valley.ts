import * as T from 'three'
import {V,Paint,color,tau,ring,random,abs,cos,sin,pow} from './paint.js'

// Layers are painted from the arena outwards, staying in place as the
// viewer orbits. The fog here depends on elevation and distance from the
// valley centre so a zoom lens cannot bring back very distant detail.
export function valley(){
  const group=new T.Group()
  const far=new Paint(),rand=random(89207)
  const haze=color(0x81b0b7)
  function stack(a:number,d:number,r:number,h:number,w:number,light:number) {
    const pos=ring(a,d)
    const n=8
    const shape=Array.from({length:n},(_,i)=>ring(i*tau/n+.08*rand(),(.68+rand()*.52)*r))
    const top=shape.map(()=>h+rand()*r*.45)
    const rock=color(0x294561).lerp(haze,light)
    const rim=color(0x557885).lerp(haze,light)
    const lee=color(0x25455a).lerp(haze,light)
    const drift=rand()*r-.45*r
    const point=(i:number,j:number)=>{
      const y=top[i]
      const v=shape[i].clone().multiplyScalar([1.35,.98,1,.69][j])
      v.z*=w
      v.x+=drift*j/3
      return v.add(pos).setY([-17,y-2*r,y-r*.35,y][j])
    }
    for(let i=0;i<n;i++){
      const k=(i+1)%n
      const shade=rock.clone().lerp(rim,(1-sin((i+.5)*tau/n))*.4)
      const v=(j:number)=>[haze,lee.clone().lerp(shade,.32),shade,rim][j]
      for(let j=0;j<3;j++){
        const c=v(j),b=v(j+1)
        far.quad(point(i,j),point(k,j),point(k,j+1),point(i,j+1),c,c,b)
      }
      far.tri(point(i,3),point(k,3),pos.clone().setY(h+.04*r),rim)
    }
  }
  // Stepped basalts breaking the skyline. A low saddle on the north and
  // south axes opens up a bank of mist behind the central flight corridor.
  for(let tier=0;tier<3;tier++){
    const dist=49-14*tier
    for(let i=0;i<61;i++){
      const a=(i+rand())*tau/61
      const close=pow(abs(cos(a-.08)),12)
      const s=(.5+rand()*.9)*(dist/9)
      const y=2+rand()*(10-tier*2)-tier*2.3
      const h=y-close*(6+2*tier)
      const d=dist+rand()*8
      stack(a,d,s,h,.87,.72-tier*.29)
      for(let j=0;j<3;j++)stack(a+.09*rand(),d-.61*s,s*(.14+rand()*.33),h+rand()*4-2,1,.67-tier*.29)
    }
  }
  // Segmental arches with narrow coping stones. Open bays show the ridges
  // through the viaduct, including when viewed from below.
  for(const sign of [-1,1]){
    const p=(u:number,h:number,t:number)=>new V(sign*u,h+u*.047,sign*(24.2+u*.23+t))
    for(let i=-4;i<4;i++){
      const x=i*5.6+.85,y=1.31+sign*.3
      const wall=color(0x385b72),sill=color(0x7298a1),soffit=color(0x2d5066)
      for(const t of [-.68,.68]){
        const span=(u:number,v:number,h:number,H:number,c:T.Color)=>{
          far.quad(p(u,h,t),p(v,h,t),p(v,H,t),p(u,H,t),color(c,.76),color(c,.76),c)
        }
        for(let k=0;k<13;k++){
          const a=k*Math.PI/13,b=(k+1)*Math.PI/13
          const arch=(a:number,r:number,t:number)=>p(x+cos(a)*r,y-3.23+sin(a)*r,t)
          const A=arch(a,2.2,t),B=arch(b,2.2,t),C=arch(b,2.52,t),D=arch(a,2.52,t)
          far.quad(A,B,C,D,wall,wall,color(sill,.81+rand()*.23))
          far.quad(C,D,p(D.x*sign,y-.3,t),p(C.x*sign,y-.3,t),wall)
          if(t<0)far.quad(A,B,arch(b,2.2,-t),arch(a,2.2,-t),soffit)
        }
        span(x+2.2,x+3.4,-14,y-3.2,wall)
        span(x+2.06,x+3.54,y-3.42,y-3.19,sill)
        span(x+2.52,x+3.08,y-3.25,y-.3,wall)
        span(x-2.8,x+2.8,y-.31,y-.13,soffit)
        span(x-2.8,x+2.8,y-.13,y,sill)
        span(x-2.8,x+2.8,y,y+.21,wall)
      }
      far.quad(p(x-2.8,y,-.68),p(x+2.8,y,-.68),p(x+2.8,y,.68),p(x-2.8,y,.68),sill)
      for(let j=0;j<4;j++){
        const at=p(x+2.8-j*1.4,y,-.58)
        far.turned(at,[[0,.09,0],[.55,.08,0x527184],[.59,0,0x85a998]],4)
      }
      if(abs(i)>1){
        const at=p(x+2.8,y,0),H=2.5+rand()*4
        far.turned(at,[[0,1,0],[.56,.88,0x598591],[.69,.72,0x8da799],[H,.47,0x425f74],
          [H+.15,.88,0x7d9683],[H+.36,.86,0x375669],[H+.98,.12,0x608f89],[H+1.52,0,0xbca775]],6)
      }
    }
  }
  const backdrop=far.mesh('雾谷与引水桥')
  backdrop.material.fog=false
  backdrop.material.onBeforeCompile=(shader)=>{
    shader.vertexShader='varying vec3 hill;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n hill=position;')
    shader.fragmentShader='varying vec3 hill;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float air=.09+.82*(1.-smoothstep(-9.,4.,hill.y))+.11*smoothstep(20.,46.,length(hill.xz));
      vec3 mist=mix(vec3(.082,.21,.31),vec3(.44,.36,.24),clamp(.22-.023*hill.x,0.,1.));
      diffuseColor.rgb=mix(diffuseColor.rgb*.74,mist,clamp(.15+air*.54,0.,.87));
    `)
  }
  group.add(backdrop)
  const sky=new T.Mesh(new T.SphereGeometry(104,48,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    vertexShader:`varying vec3 dir; void main(){
      dir=position-cameraPosition;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader:`varying vec3 dir; void main(){
      vec3 d=normalize(dir);
      vec3 cloud=mix(vec3(.26,.45,.52),vec3(.62,.55,.40),clamp(.31-d.x*.82,0.,1.));
      vec3 sky=mix(cloud,vec3(.062,.22,.37),smoothstep(.0,.52,d.y));
      gl_FragColor=vec4(sky,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  }))
  group.add(sky)
  return group
}
