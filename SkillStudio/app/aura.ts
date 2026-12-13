import * as T from 'three'
import type {Point} from '../sdk/model.js'
import {createSkill} from '../sdk/document.js'
import {Batch,Ink} from '../vfx/material.js'
import {V,TAU,up,arc,axes,band,clamp,fract,from,gem,noise,smooth} from '../vfx/forms.js'

export interface AuraLayer {
  expression?:import('../sdk/model.js').Skill['expression']
  kind:'shield'|'dash'|'blink'|'return'|'push'|'launch'
  /** 单段 dash 的表现。回位的 start 已是折返点，和 kind='return' 的整段往返不同。 */
  travel?:'through'|'return'
  time:number
  duration:number
  start:Point
  pos:Point
  height:number
  color:string
  accent:string
}

// 球面每个三角片拥有独立的质心。在消散阶段绕自身切线翻转，整片飞离表面。
function facets(){
  const geo=new T.IcosahedronGeometry(1,4)
  const positions=geo.getAttribute('position')
  const centers=new T.BufferAttribute(new Float32Array(4*positions.count),4)
  const dir=V(),p=V()
  for(let i=0;i<positions.count;i+=3){
    dir.setScalar(0)
    for(let j=0;j<3;j++)dir.add(p.fromBufferAttribute(positions,i+j))
    dir.multiplyScalar(1/3)
    for(let j=0;j<3;j++)centers.setXYZW(i+j,dir.x,dir.y,dir.z,noise(i+77))
  }
  geo.setAttribute('facet',centers)
  return geo
}

function glass(geo:T.BufferGeometry){
  const material=new T.ShaderMaterial({
    // 先背面后正面，避免球壳近侧的描边被远侧窗格重新覆盖。
    side:T.DoubleSide,transparent:true,depthWrite:false,depthTest:true,forceSinglePass:false,
    uniforms:{clock:{value:0},reveal:{value:0},shatter:{value:0},colorA:{value:new T.Color()},colorB:{value:new T.Color()}},
    vertexShader:/* glsl */`
      attribute vec4 facet;
      uniform float shatter;
      varying vec3 sphere,eye,n;
      varying float broken;
      void main(){
        float t=smoothstep(.19*facet.w,.78+.22*facet.w,shatter);
        broken=t;
        sphere=position;
        vec3 normalDir=normalize(facet.xyz);
        vec3 pivot=normalize(cross(normalDir,vec3(.22,1.,.01)));
        vec3 piece=position-facet.xyz;
        float angle=t*(facet.w-.5)*9.;
        piece=piece*cos(angle)+cross(pivot,piece)*sin(angle)+pivot*dot(pivot,piece)*(1.-cos(angle));
        vec3 p=facet.xyz+piece*(1.-t*.91)+normalDir*t*(.16+.47*facet.w);
        p.y+=t*(.54*facet.w-.34*t);
        vec4 view=modelViewMatrix*vec4(p,1.);
        eye=-view.xyz;
        n=normalMatrix*position;
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:/* glsl */`
      uniform vec3 colorA,colorB;
      uniform float clock,reveal;
      varying vec3 sphere,eye,n;
      varying float broken;
      float stripe(float d,float w){
        float aa=min(.04,max(.0003,fwidth(d)*.68));
        return 1.-smoothstep(max(0.,w-aa),w+aa,abs(d));
      }
      void main(){
        vec3 p=normalize(sphere);
        float angle=atan(p.z,p.x)+clock*.19;
        float fy=p.y*.5+.5;
        float cut=1.14*reveal-fy;
        float alpha=smoothstep(0.,.12,cut)*(1.-broken);
        float leading=1.-smoothstep(.02,.095,cut);
        float facing=abs(dot(normalize(n),normalize(eye)));
        float rim=pow(1.-facing,2.3);
        float shimmer=.5+.5*sin(clock*2.5-8.*p.y+sin(4.*angle)*1.36);
        // 以球面方位构建连瓣拱窗。中央留透，双层细边只在边侧汇合处变亮。
        float col=.5+.5*cos(angle*8.);
        float arch=sqrt(max(.0,col));
        float vertical=abs(p.y+.028);
        float line=vertical-.22-.435*arch;
        float second=vertical-.27-.465*arch;
        float edge=max(stripe(line,.007),stripe(second,.0035));
        float rimBand=stripe(vertical-.743,.004)+.73*stripe(vertical-.773,.011);
        float leaves=stripe(abs(vertical-.75)-.117*col,.007);
        float jewels=stripe(abs(p.y+.028)+.36*(1.-arch)-.035,.007);
        float pulse=.5+.5*cos(angle*8.-clock*2.6);
        float detail=clamp(.69*edge+.81*rimBand+.49*leaves+.88*jewels,0.,1.);
        float flash=stripe(fy-fract(clock*.29)*1.34+.17,.022)*.18;
        float glint=pow(shimmer,8.)*.47;
        vec3 primary=pow(max(colorA,vec3(.003)),vec3(1.65));
        vec3 gild=pow(max(colorB,vec3(.003)),vec3(1.34));
        vec3 tint=mix(primary,gild,detail*(.31+.48*pulse));
        vec3 c=tint*(.38+rim*2.92+glint*.82+broken*1.4)
          +detail*(.45+1.25*pulse)*mix(primary,gild,.73)
          +(leading*.84+rim*.23+flash)*mix(primary,vec3(1.),.39);
        float opacity=.048+.054*shimmer+.66*rim+.29*leading+flash+detail*mix(.22,.5,rim)+.57*broken;
        float side=gl_FrontFacing?1.:.45;
        gl_FragColor=vec4(c,clamp(opacity*alpha*side,0.,.88));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const shell=new T.Mesh(geo,material)
  shell.renderOrder=2
  shell.name='Aura/glass'
  shell.frustumCulled=false
  shell.raycast=()=>{}
  return shell
}

const right=V(1),forward=V(0,0,1)
const radial=(a:number)=>V(Math.cos(a),0,Math.sin(a))

class LayerView {
  readonly root=new T.Group()
  private shell:ReturnType<typeof glass>
  private bands=new Batch('status','ribbon')
  private sparks=new Batch('status','spark')
  private crystals=new Batch('status','surface')
  private paint=createSkill('光迹','aura')
  constructor(scene:T.Scene,geometry:T.BufferGeometry){
    this.shell=glass(geometry)
    this.root.add(this.shell,this.bands.mesh,this.sparks.mesh,this.crystals.mesh)
    this.root.name='Aura'
    this.paint.glow=1.27
    scene.add(this.root)
  }
  sample(layer:AuraLayer){
    const {color,accent,time,pos,start}=layer
    this.root.visible=true
    this.paint.color=color
    this.paint.expression=layer.expression
    this.paint.accent=accent
    this.bands.reset()
    this.sparks.reset()
    this.crystals.reset()
    this.shell.visible=layer.kind==='shield'
    if(layer.kind==='shield')this.shield(layer)
    else if(layer.kind==='blink')this.blink(layer)
    else if(layer.kind==='dash'&&layer.travel)this.dashWake(layer)
    else if(time>=layer.duration)this.settle(layer)
    else this.travel(layer)
    const ground=Math.min(pos.y,start.y)
    for(const batch of [this.bands,this.sparks,this.crystals])batch.commit(this.paint,time,color,ground)
  }
  private shield({pos,height:h,time:t,duration:d,color,accent}:AuraLayer){
    const at=from(pos)
    const rise=smooth(t/Math.min(.28,d*.32)),breakup=clamp((t-d)/Math.min(.41,d*.33)+1)
    const power=rise*(1-smooth(breakup))
    const r=h*.543*(.77+.23*rise+.012*Math.sin(4*t))
    const shell=this.shell
    shell.position.copy(at).addScaledVector(up,h*.515)
    shell.scale.set(r,h*.621,r)
    const uniforms=shell.material.uniforms
    uniforms.clock.value=t
    uniforms.shatter.value=breakup
    uniforms.reveal.value=rise
    uniforms.colorA.value.set(color)
    uniforms.colorB.value.set(accent)
    const base=at.clone().addScaledVector(up,.021)
    arc(this.bands,base,right,forward,r*.793,r*.033,t,TAU,.19,power)
    arc(this.bands,base,right,forward,r*.866,r*.015,-t,TAU,.72,power)
    for(let i=0;i<8;i++){
      const a=i*TAU/8+t*.39
      const axis=radial(a)
      const mid=base.clone().addScaledVector(axis,r*.86)
      const tip=mid.clone().addScaledVector(up,r*.115*power)
      arc(this.bands,base,right,forward,r*.751,r*.046,a+.021,.65,.64,power*.81)
      if(power>.01)gem(this.crystals,mid,tip,power*r*.028,.73,a,1.34,4)
      this.sparks.emit(tip,r*.168,.67,power*.85)
    }
    // 两个倾斜的环绕轨道经过球面，前后层次由真实深度决定。
    for(let i=0;i<2;i++){
      const axis=radial(t*.41+i*Math.PI)
      const ortho=radial(t*.41+i*Math.PI+Math.PI/2).addScaledVector(up,.48).normalize()
      const phase=t*1.8+i*.86
      arc(this.bands,shell.position,axis,ortho,r*1.071,r*.028,phase,4.17,i?.58:.08,power*.76)
      const star=shell.position.clone().addScaledVector(axis,Math.cos(phase+3.5)*r*1.07)
        .addScaledVector(ortho,Math.sin(phase+3.5)*r*1.07)
      this.sparks.emit(star,r*.19,.75,power*.8)
      this.sparks.emit(star,r*.38,.21,.42*power,Ink.Halo)
    }
    for(let i=0;i<58;i++){
      const u=fract(noise(i+13)+t*(.24+noise(i)*.16))
      const angle=noise(i+45)*TAU+t*.48
      const offset=radial(angle).multiplyScalar(Math.sqrt(1-(2*u-1)**2))
      offset.y=(u-.5)*2
      const p=offset.multiply(shell.scale).multiplyScalar(1.024+breakup*(.16+noise(i+17)*.43))
        .add(shell.position)
      if(p.y<at.y||u>rise+.02)continue
      this.sparks.emit(p,r*(.042+.063*noise(i+82)),noise(i+8),
        Math.sin(Math.PI*u)*rise*(1-breakup)*(.61+breakup),i%4?Ink.Dust:Ink.Star)
    }
  }
  private blink({time:t,duration:d,start,pos,height:h}:AuraLayer){
    const arrive=t>=d
    const u=arrive?clamp((t-d)/.32):clamp(t/d)
    const power=arrive?1-smooth(u):smooth(u*2.2)
    const p=from(arrive?pos:start)
    const radius=h*.44*(arrive?.67+.43*smooth(u*1.6):1-.62*smooth(u))
    const foot=p.clone().addScaledVector(up,.022)
    arc(this.bands,foot,right,forward,radius,radius*.16,0,TAU,.21,power)
    arc(this.bands,foot,right,forward,radius*1.14,radius*.046,0,TAU,.76,power)
    for(let i=0;i<14;i++){
      const dir=radial(i*TAU/14+t*1.84)
      const side=V().crossVectors(dir,up)
      const peak=h*(.71+.51*noise(i+9))
      band(this.bands,14,i%3?.08:.75,power,(f,c,w)=>{
        const spread=.51+.42*Math.sin(Math.PI*f)+.14*f
        const bias=.09*Math.sin(Math.PI*f)
        c.copy(foot).addScaledVector(up,peak*f).addScaledVector(dir,radius*spread)
          .addScaledVector(side,h*bias)
        w.copy(side).multiplyScalar(h*(.019+.027*noise(i+12))*Math.sin(f*Math.PI))
        return Math.sin(f*Math.PI)**.4
      })
      const spark=foot.clone().addScaledVector(up,peak*(arrive?.88-.5*u:.26+.67*u))
        .addScaledVector(dir,radius*.84)
      this.sparks.emit(spark,h*(.056+noise(i)*.082),noise(i+7),power)
    }
    const y=h*(arrive?1-u:u)
    const sweep=foot.clone().addScaledVector(up,y)
    arc(this.bands,sweep,right,forward,radius*.91,h*.043,t*4,TAU,.6,power)
    this.sparks.emit(sweep,h*.5,.25,power*.86,Ink.Halo)
    if(arrive){
      const a=from(start).addScaledVector(up,h*.56),b=p.addScaledVector(up,h*.56)
      const {x,y}=axes(b.clone().sub(a))
      for(let i=0;i<5;i++){
        const phase=i*TAU/5
        band(this.bands,22,i%2?.77:.12,power*.64,(f,c,w)=>{
          const k=Math.sin(Math.PI*f)
          w.copy(x).multiplyScalar(Math.cos(phase+f*2)).addScaledVector(y,Math.sin(phase+f*2))
          c.copy(a).lerp(b,f).addScaledVector(w,h*.14*k)
          w.multiplyScalar(h*.012*k)
          return k
        })
      }
    }
  }
  private settle({time,duration,pos,height:h,kind}:AuraLayer){
    const u=clamp((time-duration)/.2),fade=1-smooth(u)
    const kick=1-(1-u)**3
    const floor=from(pos).addScaledVector(up,.024)
    const radius=h*(kind==='launch'?.52:.36)
    arc(this.bands,floor,right,forward,radius*(.42+.58*kick),h*.047,0,TAU,.12,fade)
    arc(this.bands,floor,right,forward,radius*(.19+.59*kick),h*.021,0,TAU,.78,fade)
    for(let i=0;i<21;i++){
      const axis=radial(noise(i+56)*TAU)
      const p=floor.clone().addScaledVector(axis,radius*(.24+kick*(.32+noise(i+7)*.57)))
        .addScaledVector(up,h*(.06+.11*noise(i+91))*Math.sin(Math.PI*u))
      this.sparks.emit(p,h*(.041+.071*noise(i+11)),noise(i+39),fade*.85,i%3?Ink.Dust:Ink.Star)
    }
    this.sparks.emit(floor,radius*.84,.14,fade*.56,Ink.Halo)
  }
  private dashWake({time:t,duration:d,start,pos,height:h,travel}:AuraLayer){
    const at=from(pos),delta=at.clone().sub(from(start))
    const extent=Math.hypot(delta.x,delta.z)
    if(extent<h*.001||t<=0)return
    const back=travel==='return'
    const progress=smooth(t/d),fade=1-smooth((t-d)/.2)
    // 与直线位移共用 smoothstep。只留下最近一小段路程，冲刺距离再长也不会横贯全屏。
    const lag=back?.29:.215
    const tail=Math.min(1-smooth((t-lag)/d)/progress,(back?2.25:1.95)*h/extent)
    const power=fade*smooth(t/Math.min(.065,d*.25))*smooth(tail*extent/(h*.38))
    if(power<.002)return
    const side=V(delta.z/extent,0,-delta.x/extent)
    const station=(s:number,p:T.Vector3)=>p.copy(at).addScaledVector(delta,-tail*(1-s))
    const phase=t*5.8
    // 穿身的两束细线向前收尖。回位则绕同一条轴交叉，落脚时一起卷回脚边。
    for(const sign of [-1,1]){
      for(let i=0;i<5;i++){
        const core=i===0,main=i===1
        const length=core||main?1:.54+noise(i+19*sign)*.44
        const width=core?.083:main?.022:.009
        const hue=core?.06:main?.84:i%2?.52:.14
        band(this.bands,back?30:16,hue,power*(core?.39:main?.94:.72),(u,c,w)=>{
          const s=1-length*(1-u),k=Math.sin(Math.PI*u)**.68
          const wing=back?.038+.24*Math.sin(Math.PI*s):.083+.27*(1-s)
          const offset=core||main?0:(i-3)*.16+.035*Math.sin(6*s+i+phase)
          const angle=back?phase-TAU*.83*s+offset*2:.13+offset
          const radius=h*sign*wing
          const lift=back?.4-.29*s**3:.47-.11*s+offset
          station(s,c).addScaledVector(side,radius*Math.cos(angle))
            .addScaledVector(up,h*lift+radius*Math.sin(angle))
          w.copy(up).multiplyScalar(Math.cos(angle+.48)).addScaledVector(side,-Math.sin(angle+.48))
            .multiplyScalar(h*width*k)
          return smooth(u*3)*smooth((1-u)*8)
        })
      }
      // 贴地的残迹从两侧指向脚跟。回位用弯曲的叶脉，穿身用两道锐角折线。
      for(let i=0;i<2;i++){
        const head=.995-i*.34
        band(this.bands,16,i?.17:.66,power*(i?.61:.91),(s,c,w)=>{
          const k=Math.sin(Math.PI*s)
          const span=back?.28*k:.255*(1-s)
          station(head-(back?.64:.3)*(1-s),c).addScaledVector(up,.018*h)
            .addScaledVector(side,sign*h*span*(1-.22*i))
          w.copy(side).multiplyScalar(h*.033*k**.58)
          return smooth(s*4)*smooth((1-s)*7)
        })
      }
    }
    // 三层倾斜薄幕在身后依次淡出，避免用整团光晕盖住头、手和接触点。
    for(let i=0;i<3;i++){
      const s=.77-i*.275
      band(this.bands,16,back?.46:.08,power*(.34-i*.082),(u,c,w)=>{
        const k=Math.sin(Math.PI*u)
        station(s+.14*(u-.5),c).addScaledVector(up,h*(.06+.81*u))
        w.copy(side).multiplyScalar(h*k**.6*(.09+.17*smooth((u-.46)*4)))
        return k**.46
      })
    }
    const p=V()
    for(let i=0;i<29;i++){
      const age=fract(noise(38+i)+t*(back?1.9:2.8))
      const s=back?age:1-age
      const theta=TAU*noise(i+4)+(back?phase-s*5:0)
      const r=h*(.17+.21*noise(i+76))*(1-s*.63)
      station(s,p).addScaledVector(side,r*Math.cos(theta))
        .addScaledVector(up,h*(back?.42-.3*s:.42)+r*Math.sin(theta))
      this.sparks.emit(p,h*(.033+.047*noise(i+8)),noise(i+21),power*Math.sin(Math.PI*s),i%6?Ink.Dust:Ink.Star)
    }
    this.sparks.emit(station(.93,p).addScaledVector(up,h*(back?.11:.35)),h*.35,.15,power*.43,Ink.Halo)
  }
  private travel({time:t,duration:d,start,pos,height:h,kind}:AuraLayer){
    const p=from(pos),a=from(start),delta=p.clone().sub(a)
    const u=clamp(t/d),lifted=kind==='launch',back=kind==='return',push=kind==='push'
    const fade=smooth(u/.11)*(1-smooth((u-.81)/.19))
    // 用位移节点相同的缓动函数重建近期位置，回身时能保留转向前的轨迹。
    const curve=(v:number)=>lifted?v:back?smooth(2*Math.min(v,1-v)):push?v*(2-v):smooth(v)
    const travel=curve(u)
    const window=Math.min(.29/d,u,.74)
    const location=(f:number,out:T.Vector3)=>{
      const q=u-window*(1-f)
      out.copy(a).addScaledVector(delta,curve(q)/Math.max(.00001,travel))
      if(lifted)out.y=start.y+delta.y*q*(1-q)/Math.max(.00001,u*(1-u))
      return out
    }
    const head=p.clone().addScaledVector(up,h*.53)
    const horizontal=delta.clone().setY(0)
    const {x,y,z}=axes(lifted?up:horizontal)
    const wing=lifted?forward:y
    const speed=Math.min(1,location(0,V()).distanceTo(p)/h*1.7)
    // 中心的宽薄光幕负责色彩余迹，边缘用独立的窄带保留速度方向。
    for(const plane of [x,wing])band(this.bands,25,.04,.28*fade*speed,(s,c,w)=>{
      location(s,c).addScaledVector(up,h*.51)
      w.copy(plane).multiplyScalar(h*(.2+.23*s))
      return smooth(s*1.5)*smooth((1-s)*4)
    })
    for(let i=0;i<18;i++){
      const theta=TAU*i/18
      const side=Math.cos(theta),high=Math.sin(theta)
      const power=fade*(.26+.69*speed)
      const length=i<3?1:.44+.53*noise(42+i)
      const width=h*(i<3?.074:.008+noise(i+79)*.009)
      const end=V()
      band(this.bands,22,i%4===0?.71:.09,power,(s,c,w)=>{
        const f=1-length*(1-s),swell=Math.sin(Math.PI*s)**.74
        const spread=.13+.15*s+.063*Math.sin(s*4+i+t*9)
        location(f,c).addScaledVector(up,h*.53)
        c.addScaledVector(x,side*h*spread).addScaledVector(wing,high*h*spread*(lifted?1:1.4))
        w.copy(x).multiplyScalar(high).addScaledVector(wing,-side).multiplyScalar(width*swell)
        end.copy(c)
        return Math.sqrt(s)*(.44+.56*swell)
      })
      this.sparks.emit(end,h*(.038+.058*noise(i+9)),i%3?.23:.72,power*.85,i%3?Ink.Dust:Ink.Star)
    }
    const radius=h*(push?.43:.35)
    for(let i=0;i<3;i++){
      const at=location(1-i*.28,V()).addScaledVector(up,h*.53)
      const spin=t*4.8+TAU*i/3
      arc(this.bands,at,x,wing,radius*(1+i*.04),h*.022,spin,4.7,i===1?.75:.14,fade*(.9-.18*i))
    }
    for(let i=0;i<53;i++){
      const s=fract(noise(i)+t*1.7)
      const sample=location(s,V()).addScaledVector(up,h*.53)
      const theta=noise(21+i)*TAU
      sample.addScaledVector(x,Math.cos(theta)*h*.32).addScaledVector(wing,Math.sin(theta)*h*.32)
        .addScaledVector(z,h*(noise(i+15)-.5)*.21)
      this.sparks.emit(sample,h*(.026+noise(88+i)*.048),noise(i+8),fade*Math.sin(s*Math.PI),i%5?Ink.Dust:Ink.Star)
    }
    this.sparks.emit(head,h*.62,.2,fade*.49,Ink.Halo)
    const floor=from(start).addScaledVector(up,.024)
    const ring=h*.48*smooth(u*4)
    arc(this.bands,floor,right,forward,ring,h*.023,t,TAU,.21,fade*(1-u))
  }
  dispose(){
    this.root.removeFromParent()
    this.shell.material.dispose()
    this.bands.dispose()
    this.sparks.dispose()
    this.crystals.dispose()
  }
}

/** 局部时钟即完整状态。每个并发图层复用同一组批次，球体几何在场景内共享。 */
export class Aura {
  private readonly geometry=facets()
  private readonly pool:LayerView[]=[]
  constructor(private scene:T.Scene){}
  update(layers:readonly AuraLayer[]){
    let n=0
    for(const layer of layers){
      const decay=layer.kind==='blink'?.32:layer.kind==='shield'?0:.2
      if(!(layer.duration>0&&layer.height>0&&layer.time>=0&&layer.time<layer.duration+decay))continue
      const view=this.pool[n]??=new LayerView(this.scene,this.geometry)
      view.sample(layer)
      n++
    }
    for(;n<this.pool.length;n++)this.pool[n].root.visible=false
  }
  dispose(){
    for(const view of this.pool)view.dispose()
    this.pool.length=0
    this.geometry.dispose()
  }
}
