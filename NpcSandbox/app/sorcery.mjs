import * as T from 'three'
import {driveContacts} from '../sdk/director.mjs'
import {arcFX} from './arc-fx.mjs'

// Metres, Y up, seconds. No frame history or render-time RNG is needed for a seek.
const {sin,cos,exp,PI,pow,min,max}=Math,tau=2*PI
const clamp=x=>min(1,max(0,x))
const smooth=x=>(x=clamp(x),x*x*(3-2*x))
const V=()=>new T.Vector3()
const finish=`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`
const additive={transparent:true,depthWrite:false,blending:T.AdditiveBlending}
const atmosphere=`
  float hash(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float mist(vec2 p){
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
               mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
  }
`
const attribute=(g,name,n,size,instanced=false)=>{
  const Attr=instanced?T.InstancedBufferAttribute:T.BufferAttribute
  const a=new Attr(new Float32Array(n*size),size).setUsage(T.DynamicDrawUsage)
  g.setAttribute(name,a)
  return a
}

// One dynamic strip batch. Widths are in world units. The extrusion follows the
// projected tangent so each stroke keeps its silhouette in a reverse shot.
function filaments(group){
  const g=new T.BufferGeometry(),capacity=4096
  const pos=attribute(g,'position',capacity*2,3)
  const axis=attribute(g,'axis',capacity*2,3)
  const tint=attribute(g,'tint',capacity*2,4)
  const width=attribute(g,'width',capacity*2,1)
  const flow=attribute(g,'flow',capacity*2,2)
  g.setIndex(new T.BufferAttribute(new Uint16Array(capacity*6),1).setUsage(T.DynamicDrawUsage))
  const mat=new T.ShaderMaterial({...additive,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:`
      attribute vec3 axis; attribute float width; attribute vec4 tint;
      attribute vec2 flow;
      varying vec4 ink; varying float edge; varying vec2 current;
      void main(){
        vec4 mv=modelViewMatrix*vec4(position,1.);
        vec3 d=mat3(modelViewMatrix)*axis;
        vec2 tangent=d.xy*mv.z-mv.xy*d.z;
        vec2 n=vec2(tangent.y,-tangent.x)*inversesqrt(max(1e-13,dot(tangent,tangent)));
        edge=sign(width);
        current=flow;
        float w=max(abs(width),-.00145*mv.z);
        mv.xy+=n*w*edge;
        ink=vec4(tint.rgb,tint.a*abs(width)/w);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      varying vec4 ink; varying float edge; varying vec2 current;
      ${atmosphere}
      void main(){
        float x=abs(edge), halo=1.-smoothstep(.03,1.,x);
        float line=exp(-28.*x*x);
        float strength=.42*halo+1.65*line;
        if(current.y>.5){
          vec2 p=vec2(current.x,edge*2.2);
          float roll=mist(p);
          float slip=mist(p*vec2(2.3,3.9)+roll*2.2);
          float wave=mist(p*vec2(3.5,6.9)+slip*.84);
          float distanceToCore=abs(edge+(roll-.5)*.61);
          float fibre=.66*roll+.51*slip+.23*wave-.83*distanceToCore;
          strength=halo*(.072+.54*smoothstep(.13,.61,fibre)
                      +.95*smoothstep(.72,.87,fibre));
        }
        gl_FragColor=vec4(ink.rgb*strength,ink.a);
        ${finish}
      }`
  })
  const mesh=new T.Mesh(g,mat)
  mesh.frustumCulled=false
  group.add(mesh)
  const d=V(),prev=V(),before=V()
  let i,k,first
  return {
    reset(){i=k=0},
    start(){first=i},
    point(p,w,c,e,scroll){
      if(i>=capacity*2)throw Error('魔法流丝超出容量')
      const link=i>first
      if(link){
        d.subVectors(p,i===first+2?prev:before)
        for(let j=i-2;j<i;j++)axis.setXYZ(j,d.x,d.y,d.z)
        d.subVectors(p,prev)
        g.index.array[k++]=i-2;g.index.array[k++]=i-1;g.index.array[k++]=i
        g.index.array[k++]=i;g.index.array[k++]=i-1;g.index.array[k++]=i+1
      }
      for(let j=i;j<i+2;j++){
        pos.setXYZ(j,p.x,p.y,p.z)
        flow.setXY(j,scroll??0,scroll==null?0:1)
        tint.setXYZW(j,c.r,c.g,c.b,e)
        axis.setXYZ(j,d.x,d.y,d.z)
        width.setX(j,(j===i?-1:1)*max(.00001,w))
      }
      before.copy(prev);prev.copy(p);i+=2
    },
    flush(){
      mesh.visible=k>0;g.setDrawRange(0,k)
      if(!k)return
      for(const a of [pos,axis,tint,width,flow,g.index])a.needsUpdate=true
    }
  }
}

// Tiny pinpricks, soft light and a few bright, flaring points share one batch.
function motes(group,glow){
  const g=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry())
  const capacity=640
  const centre=attribute(g,'centre',capacity,3,true),shape=attribute(g,'shape',capacity,3,true)
  const tint=attribute(g,'tint',capacity,4,true)
  const mat=new T.ShaderMaterial({...additive,uniforms:{tex:{value:glow}},
    vertexShader:`
      attribute vec3 centre,shape; attribute vec4 tint;
      varying vec4 ink; varying vec2 st; varying float flare;
      void main(){
        vec4 mv=modelViewMatrix*vec4(centre,1.);
        vec2 s=max(vec2(-mv.z*.0028),shape.xy);
        mv.xy+=position.xy*s;
        st=uv*2.-1.; flare=shape.z;
        ink=vec4(tint.rgb,tint.a*shape.x/s.x);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      uniform sampler2D tex; varying vec2 st; varying vec4 ink; varying float flare;
      ${atmosphere}
      void main(){
        float g=texture2D(tex,st*.5+.5).a;
        if(flare<0.){
          vec2 p=st*2.5+vec2(flare,flare*.46);
          float v=mist(p)+.5*mist(p*2.26)+.2*mist(p*5.);
          float smoke=smoothstep(.51,1.1,v)*sqrt(g);
          gl_FragColor=vec4(ink.rgb*smoke,ink.a);
        }else{
          float hot=exp(-65.*dot(st,st));
          float star=exp(-abs(st.y)*140.)*exp(-abs(st.x)*4.)+
                     .44*exp(-abs(st.x)*190.)*exp(-abs(st.y)*6.);
          gl_FragColor=vec4(ink.rgb*(.76*g+1.95*hot+flare*star),ink.a);
        }
        ${finish}
      }`
  })
  const mesh=new T.Mesh(g,mat)
  group.add(mesh);mesh.frustumCulled=false
  let n
  return {
    reset(){n=0},
    add(p,w,c,e,flare=0,h=w){
      if(e<=.001)return
      if(n>=capacity)throw Error('魔法微粒超出容量')
      centre.setXYZ(n,p.x,p.y,p.z)
      shape.setXYZ(n,w,h,flare)
      tint.setXYZW(n++,c.r,c.g,c.b,e)
    },
    flush(){
      g.instanceCount=n;mesh.visible=n>0
      if(n)for(const a of [centre,shape,tint])a.needsUpdate=true
    }
  }
}

export function sorcery(scene,glow){
  const group=new T.Group()
  group.name='Sorcery'
  scene.add(group)
  const silk=filaments(group),dust=motes(group,glow)
  // Keep the light in the scene even between cues, avoiding shader recompiles.
  const key=new T.PointLight(0xffffff,0,2.75,1.7)
  scene.add(key)
  const gravel=new T.InstancedMesh(new T.DodecahedronGeometry(1),
    new T.MeshStandardMaterial({color:0x737172,roughness:.68,flatShading:true}),32)
  gravel.frustumCulled=false
  group.add(gravel)
  const chip=new T.Object3D()
  const base=new T.Color(),pearl=new T.Color(),gold=new T.Color(0xffb657),white=new T.Color(0xffffff)
  const silt=new T.Color(0xb6a188)
  const p=V(),q=V(),dir=V(),side=V(),up=V(),head=V()
  let seed
  function noise(i){
    let x=Math.imul(i^seed,0x45d9f3b)
    x=Math.imul(x^(x>>>16),0x45d9f3b)
    return ((x^(x>>>16))>>>0)/4294967296
  }
  const axis=(o,a,b,c)=>p.copy(o).addScaledVector(dir,a).addScaledVector(up,b).addScaledVector(side,c)
  const arc=arcFX(group,{silk,dust,base,pearl,gold,noise,dir,side,up,head})

  // A travelling actor only disturbs the ground. No launch, light or impact.
  function footDust(from,to,t,fade){
    dir.subVectors(to,from).setY(0).normalize()
    side.set(-dir.z,0,dir.x);up.set(0,1,0)
    driveContacts.forEach((land,index)=>{
      const age=t-land,sideOffset=index%2?.112:-.112
      const amount=fade*smooth((age+.19)/.16)*(1-smooth((age-.05)/.33))
      if(amount<=0)return
      const drift=max(0,age)
      for(let i=0;i<18;i++){
        const s=noise(i+index*97)
        const trail=.16*s+drift*(.48+s*.71)
        axis(from,-trail,.046+drift*(.09+s*.24),sideOffset+(noise(i+171)-.5)*(.28+.41*drift))
        dust.add(p,.18+.34*s+.37*drift,silt,.157*amount,-1-i-drift*1.4,.078+.118*s+.19*drift)
      }
      for(let i=0;i<4;i++){
        silk.start()
        for(let j=0;j<=16;j++){
          const u=j/16
          axis(from,-.06-.49*u-drift*.7,.085+.057*i+.06*sin(3*u+8*t+i),
            sideOffset*1.44+.046*cos(i+u*4))
          silk.point(p,.006*sin(PI*u),silt,.112*amount*(1-u))
        }
      }
    })
  }

  // Short, opposing open strokes fold in on the fingers. Their ends and the
  // small inward-running flecks finish at different times.
  function gather(o,t,amount,focus,brace){
    const radius=(brace?.28:.17)*(.55+.45*amount)*(1-focus*.45)
    for(let i=0;i<6;i++){
      const phase=2.4*i+(i%2?1:-1)*t*(1.9+.61*noise(i))
      const size=radius*(.62+.73*noise(i+90))
      silk.start()
      for(let j=0;j<=36;j++){
        const u=j/36,a=phase+(2.45+noise(i)*1.94)*u
        const r=size*(.17+.83*u)*(.92+.11*sin(a*3))
        const x=brace?-.42*r*u:r*(.64*cos(a+1.7*i)-.83*u)
        axis(o,x,r*.84*sin(a)-.35*r*u,r*cos(a))
        silk.point(p,(.006+.014*noise(i+15))*sin(PI*u),i===4?gold:i%3?base:pearl,
          amount*(.42+.75*pow(.5+.5*cos(11*u-t*9+i),2)))
      }
    }
    // Three hooked strokes and separate gilt lozenges describe the same seal
    // from either side. Its plane is skewed toward the palm, clear of the eyes.
    for(let i=0;i<3;i++){
      const phase=i*tau/3+t*.99
      for(let line=0;line<2;line++){
        silk.start()
        for(let j=0;j<=32;j++){
          const u=j/32,a=phase+1.64*u-.28*sin(tau*u)
          const r=radius*(1.47-.52*u+.13*sin(PI*u)-line*.11)
          axis(o,r*(cos(a)*.82+.31),r*(.86*sin(a)-.32),r*.4*cos(a+t*.41))
          silk.point(p,(line?.004:.012)*sin(PI*u),line?gold:base,amount*(line?1.2:1.6))
        }
      }
      silk.start()
      for(let j=0;j<=4;j++){
        const a=phase+1.84+.065*sin(j*PI/2),r=radius*(1.18+.16*cos(j*PI/2))
        axis(o,r*(cos(a)*.82+.31),r*(.86*sin(a)-.32),r*.4*cos(a+t*.41))
        silk.point(p,.005,gold,amount*1.75)
      }
    }
    for(let i=0;i<62;i++){
      const a=i*2.4+t*1.4,tick=noise(i+300)+t*(.48+.55*noise(i+65))
      const u=tick-Math.floor(tick)
      const r=radius*(.22+2.25*(1-u))
      axis(o,-r*noise(i+36),r*(sin(a+u)-.42),r*cos(a+u))
      dust.add(p,.01+.031*noise(i+87),i%7?pearl:gold,amount*sin(PI*u),i%11?0:2)
    }
    dust.add(o,.56,base,amount*.39)
    dust.add(o,.15,pearl,amount*.98,1.27)
  }

  function flight(origin,to,t,u,after,hit,amount){
    const distance=origin.distanceTo(to),arch=min(distance*.076,.24)
    const lead=hit?min(1,u):min(u,1+max(0,after)*12/max(distance,.1))
    const age=max(0,after)
    const span=min(lead,.94)*(hit?1-.88*smooth(age/.23):1)
    const route=x=>p.lerpVectors(origin,to,x).addScaledVector(up,arch*sin(PI*min(1,x)))
    head.copy(route(lead))
    for(let i=0;i<13;i++){
      const family=Math.floor((i-1)/4),strand=(i-1)%4
      const phase=family*tau/3+strand*.16+t*3.8
      const drift=i===0?0:(.118+.012*strand)*min(1,distance*1.4)
      const w=i===0?.027:strand===0?.027:strand===3?.005:.009
      const hue=i===0?pearl:strand===3?gold:strand===2?pearl:base
      silk.start()
      for(let j=0;j<=44;j++){
        const s=j/44,x=lead-span*s*(.63+noise(i+19)*.37)
        const a=phase+5.35*x+.34*sin(phase+x*8)
        const bend=drift*(sin(PI*s)*.78+.37*s)*(1+age*1.7)
        route(x).addScaledVector(up,bend*cos(a)).addScaledVector(side,bend*sin(a))
        const tip=pow(1-s,.7),grain=.82+.18*cos(26*x-19*t+i)
        silk.point(p,w*tip*grain,hue,amount*(i===0?1.6:strand===0?.61:1.1)*tip)
      }
    }
    for(let i=0;i<96;i++){
      const s=noise(i+60),x=lead-span*s,a=i*2.4+3*t
      const r=(.035+.18*noise(i+75))*s*(1+5*age)
      route(x).addScaledVector(up,r*sin(a)).addScaledVector(side,r*cos(a))
      dust.add(p,.011+.033*noise(i+7),i%7?base:gold,amount*(1-.7*s))
    }
    dust.add(head,.5,base,.52*amount)
    dust.add(head,.22,pearl,amount,1.8,.17)
  }

  // Ground response lags a chest-height impact. The moving front splits at
  // different radii and the chips follow ballistic arcs with one damped bounce.
  function ground(o,t,level,epic){
    if(t<0||t>.92)return
    const wave=level*(1-smooth(t/.53)),radius=.055+(epic?2.48:1.62)*(1-exp(-4.6*t))
    if(epic)arc.fracture(o,t,radius,level)
    for(let i=0;i<19&&wave>.002;i++){
      const start=noise(i+21)*tau,arc=.22+.76*noise(i+73)
      silk.start()
      for(let j=0;j<=20;j++){
        const u=j/20,a=start+arc*u
        const r=radius*(.7+.3*noise(i)+.028*sin(a*11)+.009*cos(a*39))
        p.set(o.x+r*cos(a),.014+.016*sin(PI*u),o.z+r*sin(a))
        silk.point(p,(i%3?.012:.048)*sin(PI*u)*(epic?1.8:1),i%5?base:pearl,wave*.8)
      }
    }
    for(let i=0;i<72;i++){
      const a=i*2.4,s=noise(i+203),u=max(0,t-.054*s)
      const speed=(1.35+noise(i)*1.64)*(epic?1.33:1)
      const r=.15+speed*u
      const v=.42+s*(epic?3.08:2.4),bounce=2*v/9.81,second=max(0,u-bounce)
      const y=.012+max(0,v*u-4.905*u*u,.31*v*second-4.905*second*second)
      p.set(o.x+r*cos(a),y,o.z+r*sin(a))
      const weight=level*smooth(u/.036)*(1-smooth((u-.12)/(.23+.45*s)))
      dust.add(p,.024+noise(i+25)*.034,i%4?base:gold,weight*.83)
      if(i<32&&weight>.001){
        const size=(.007+.028*noise(i+128))*weight*(epic?2.15:1)
        chip.position.copy(p)
        chip.rotation.set(i+7*u,i*3+14*u,13*u)
        chip.scale.set(size*1.3,size*.51,size*.87)
        chip.updateMatrix()
        gravel.setMatrixAt(gravel.count++,chip.matrix)
        if(epic&&u<bounce){
          silk.start()
          for(let j=0;j<=4;j++){
            const s=max(0,u-.014*(4-j)),d=.15+speed*s
            p.set(o.x+d*cos(a),.012+v*s-4.905*s*s,o.z+d*sin(a))
            silk.point(p,.25*size*j,i%3?base:gold,.17*weight*j)
          }
        }
      }
      if(i<26){
        p.set(o.x+radius*.84*cos(a),.058+t*.36*s,o.z+radius*.84*sin(a))
        dust.add(p,.4+.48*s,silt,weight*.28,-1-i-t*1.37,.12+.38*s)
      }
    }
  }

  function impact(o,t,level,brace,epic){
    const glow=exp(-t*8)*level
    dust.add(o,.96,base,glow*.7)
    dust.add(o,.44,pearl,glow*1.55,2.1,.29)
    dust.add(o,1.55,base,.26*glow,1.7,.056)
    for(let i=0;i<120;i++){
      const h=noise(i+190),a=i*2.4,r=1+4*noise(i+82)
      const life=.16+.47*h,u=t-.04*noise(i+160)
      if(u<0||u>life)continue
      const energy=level*(1-smooth(u/life))
      // The fan is biased away from the face and back toward the incoming flow.
      q.copy(dir).multiplyScalar(-.1-h*1.04)
        .addScaledVector(up,.83*sin(a)-.27).addScaledVector(side,cos(a)+(brace?.88:.08))
      const at=s=>{
        p.copy(o).addScaledVector(q,r*(1-exp(-3.6*s))/3.6)
        p.y=max(.015,p.y-2.92*s*s)
      }
      at(u)
      const color=i%5===0?gold:i%3?base:pearl
      dust.add(p,.014+.046*noise(i+2),color,energy*1.15,i%14?0:2)
      if(i%3){
        silk.start()
        for(let k=0;k<4;k++){
          at(max(.001,u-(3-k)*(.006+.009*h)))
          silk.point(p,(.001+.0015*k)*(.7+h),color,energy*(.1+.21*k))
        }
      }
    }
    if(t<.39){
      for(let i=0;i<8;i++){
        silk.start()
        for(let j=0;j<=24;j++){
          const x=j/24,a=i*2.4+x*1.12+t*2
          const r=(.09+t*2.7)*(.44+.48*noise(i+148))*(.58+.42*x)
          axis(o,-r*(.27+x*.52),r*sin(a)-r*.38,r*(cos(a)+(brace?.56:0)))
          silk.point(p,.018*sin(PI*x),i%3?base:pearl,level*(1-smooth(t/.39)))
        }
      }
    }
    if(epic)arc.burst(o,t,level,brace)
    if(!epic||!brace){
      const floorTime=t-.058*max(0,o.y)
      ground(o,floorTime,level,epic)
      if(epic)arc.freeze(o,floorTime,level)
    }
  }

  group.visible=false
  return function update(state){
    key.intensity=0
    key.position.set(0,0,0)
    key.color.copy(white)
    group.visible=false
    if(!state)return
    const {elapsed:t,time=t,origin,hand=origin,to,release,arrival,duration,kind,color,hit}=state
    if(t<0||t>=duration)return
    group.visible=true
    silk.reset();dust.reset();gravel.count=0
    arc.reset()
    seed=state.seed|0
    const epic=state.genre==='fantasy'
    const stage=smooth((duration-t)/.105)
    if(epic)state.landing?.forEach((mark,index)=>arc.landing(mark,stage,silt,index))
    if(kind==='drive'){
      if(state.from&&state.stepping)footDust(state.from,to,t,smooth((duration-t)/.105))
      silk.flush();dust.flush()
      return
    }
    if(epic)arc.prepare(state)
    else base.set(color)
    pearl.copy(base).lerp(white,.49)
    dir.subVectors(to,origin)
    if(dir.lengthSq()<1e-6)dir.set(1,0,0)
    dir.normalize()
    side.set(-dir.z,0,dir.x)
    if(side.lengthSq()<1e-6)side.set(0,0,1)
    side.normalize();up.crossVectors(side,dir)
    const fire=kind==='cast',brace=kind==='brace',evade=kind==='evade'
    const blocked=epic&&state.result==='block'
    const confirmed=epic&&state.result!==undefined?blocked||state.result==='hit':hit
    const contact=confirmed&&!evade&&(fire||brace||kind==='impact')
    const after=t-arrival,launched=t-release
    const strength=stage*(kind==='ready'?.24:1)*(epic?clamp(state.strength??1):1)
    const focus=smooth((launched+.14)/.14)
    const buildup=fire?(.21+.79*smooth(t/max(.01,release)))*(1-smooth(launched/.18)):
      kind==='impact'||evade?0:brace?1-smooth(after/.26):.59+.37*smooth(t/duration)
    const held=strength*smooth(t/.16)*buildup
    key.color.copy(base)
    if(epic&&(fire||kind==='charge'))arc.charge(state,strength)
    if(epic&&(brace||blocked&&fire))arc.shield(to,after,strength)
    if(held>.002){
      gather(hand,time,held,focus,brace)
      key.position.copy(hand);key.intensity=(epic?1.28:.48)*held
    }
    if((fire||evade&&!epic)&&launched>=0&&after<.33){
      const u=epic&&arrival===release?1:launched/max(.001,arrival-release)
      const weight=strength*(1-smooth(after/.32))*(evade?.67:1)*(epic&&contact?1-.76*smooth(after/.135):1)
      if(epic)arc.flight(origin,to,time,u,after,contact,weight)
      else flight(origin,to,time,u,after,contact,weight)
      dust.add(origin,.37,pearl,weight*exp(-launched*17),1.7)
      key.position.copy(head);key.intensity=(epic?3.12:.9)*weight
    }
    if(contact&&after>=0&&after<1.12){
      impact(to,after,strength,brace||blocked,epic)
      key.position.copy(to).addScaledVector(dir,-.09)
      if(blocked)key.color.copy(gold)
      key.intensity=(blocked?4.6:epic?5.3:2.3)*strength*exp(-after*8.4)
    }
    silk.flush();dust.flush();arc.flush()
    if(gravel.count)gravel.instanceMatrix.needsUpdate=true
  }
}
