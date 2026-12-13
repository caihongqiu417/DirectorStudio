import * as T from 'three'
import type {Point,Skill} from '../sdk/model.js'
import {Batch,Ink} from '../vfx/material.js'
import {V,TAU,body,band,noise,smooth,clamp} from '../vfx/forms.js'

interface Layer {
  skill:Skill
  time:number
  center:Point
  yaw:number
  /** Optional world socket, and local yaw direction (+1 towards +X). */
  hand?:Point
  direction?:number
}

const halfArc=80*Math.PI/180
const polar=(angle:number,r:number,y:number)=>V(Math.sin(angle)*r,y,Math.cos(angle)*r)
const vertex=/* glsl */`
  varying vec2 p;
  void main(){
    p=uv;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`
const palette=/* glsl */`
  varying vec2 p;
  uniform vec3 pigment,trim,ripple;
  uniform float intensity,alpha,clock,ornament,trail,open,blossom,fan,petals,hardness,bladeFade;
  uniform vec3 waves,amplitudes;
  uniform float direction,lead;
  const float arc=1.3962634;
  const float tau=6.2831853;
  float stroke(float d,float w){
    float aa=max(fwidth(d)*.66,.001);
    return 1.-smoothstep(max(0.,w-aa),w+aa,abs(d));
  }
  float square(float x){return x*x;}
  vec3 tone(vec3 color){return pow(max(color,vec3(.002)),vec3(.76));}
`
const output=/* glsl */`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`

// Everything is evaluated on a real horizontal plane. r=1 is the gameplay
// boundary. Shape, material, foot-light and successive pulses share that edge.
const seal=palette+/* glsl */`
  void main(){
    vec2 q=vec2(p.x*2.-1.,1.-2.*p.y);
    float r=length(q);
    float angle=atan(q.x,q.y);
    float border=1.-smoothstep(.994,1.,r);
    float az=(angle*direction/arc+1.)*.5;
    if(fan>.5)border*=1.-smoothstep(arc-.012,arc,abs(angle));
    if(border<.001)discard;
    float phase=angle*petals;
    float rose=phase+clock*.82;
    float turn=phase-clock*.64;
    float cell=abs(fract(rose/tau+.5)-.5)*2.;
    float tip=mix(.5+.5*cos(rose),1.-cell,hardness);
    float heart=.28+.49*tip*blossom;
    float lens=.25+.43*(.5+.5*cos(turn+3.14159))*blossom;
    float spread=smoothstep(.02,.96,open);
    float growth=1.-smoothstep(.16+.81*spread,.34+.85*spread,r);
    float petal=stroke(r-heart,.0055)+.56*stroke(r-heart+.032,.003);
    float petal2=stroke(r-lens,.004);
    float edge=stroke(r-.986,.010)+.6*stroke(r-.954,.0036);
    float ring=stroke(r-.813,.005)+.57*stroke(r-.838,.0035);
    float parts=fract(turn*3./tau);
    float broken=stroke(r-.895,.021)*smoothstep(.12,.22,parts)*(1.-smoothstep(.78,.88,parts));
    float ticks=stroke(sin(rose*6.),.138)*smoothstep(.9,.915,r)*(1.-smoothstep(.933,.95,r));
    float jewels=stroke(abs(r-.83)+abs(sin(turn*.5))*.35-.075,.007);
    float dew=stroke(length(vec2(r-.596,sin(rose*.5)*.37))-.045,.005);
    float gleam=pow(.5+.5*cos(angle*4.-clock*3.),8.);
    float root=stroke(r-.218,.008)+.6*stroke(r-.188,.005);
    float thread=cos(28.*r-3.4*clock+sin(phase*2.+r*7.)*.65);
    float surface=.5+.5*sin(r*49.-2.*clock+thread*1.9+sin(angle*4.-clock));
    float textureLight=pow(max(0.,surface),7.);
    vec3 d=(vec3(r)-waves)*19.;
    vec3 d2=(vec3(r+.085)-waves)*26.;
    float current=min(1.,dot(exp(-d*d),amplitudes));
    float second=min(1.,dot(exp(-d2*d2),amplitudes))*trail;
    float light=clamp(edge+ring+root*.83+petal*.87+dew*.66,0.,1.);
    float gold=clamp(jewels+ticks+.74*broken+petal2*.88,0.,1.);
    float fill=.16+.34*textureLight+.37*smoothstep(.02,.055,heart-r)*smoothstep(.23,.53,r);
    if(fan>.5){
      // Strip away the floral centre for the fan and show the exact two flanks.
      float flank=stroke((abs(angle)-arc+.017)*max(r,.15),.007);
      float fanHead=exp(-square((az-lead)*8.));
      light=clamp(edge*.76+flank+ring*.42,0.,1.);
      gold=clamp(jewels*.52+ticks*.66+.49*broken,0.,1.);
      fill=(.3*textureLight+.5*fanHead)*smoothstep(.05,.8,r);
      growth=smoothstep(.0,.45,open)*smoothstep(.06,.22,r);
    }
    vec3 color=tone(pigment);
    vec3 dark=mix(vec3(.012,.016,.027),color,.105);
    vec3 c=mix(dark,color,fill*.48);
    c=mix(c,color*(1.16+gleam*.8),light);
    c=mix(c,tone(trim)*(1.21+gleam*.75),gold);
    c+=tone(ripple)*(current*.85+second*.48);
    c+=color*(.14*textureLight+.26*exp(-abs(.97-r)*23.));
    float ink=max(max(light,gold),current);
    float opacity=mix(.29+.21*fill,.95,ink);
    if(fan>.5)opacity*=.66;
    gl_FragColor=vec4(c*intensity,opacity*alpha*growth*border*ornament);
`+output+`}`

// UV.x walks around the crescent from its trailing tip to its leading tip.
// UV.y traverses the curved wing section from the thin inner veil to the rim.
const crescent=palette+/* glsl */`
  void main(){
    float u=p.x,v=p.y;
    float speed=clock*9.;
    float envelope=pow(max(0.,sin(u*3.14159)),.45);
    float stream=v+.032*sin(u*19.-speed*1.5+v*3.)*(1.-v);
    float gleam=.5+.5*sin(speed*.6-u*16.+.5*sin(33.*u-speed));
    float fine=pow(.5+.5*cos(87.*stream+speed+sin(24.*u)),5.);
    float sheen=pow(.5+.5*cos(17.*stream+u*3.+speed*.42),3.);
    float core=exp(-square((v-.88)*12.));
    float edge=stroke(v-.95,.017);
    float accent=stroke(stream-.68,.011)+stroke(stream-.38,.012)*(.25+.7*gleam);
    float inner=stroke(stream-.175,.014)*trail;
    vec3 base=tone(pigment);
    vec3 c=mix(base*.075,base*.94,.18+.5*sheen+.25*fine+.12*gleam);
    c+=base*(.74*core+.17*fine+.24*sheen);
    c=mix(c,tone(trim)*(1.16+.27*gleam),clamp(edge+accent+inner*.76,0.,1.));
    float opacity=clamp(v*.9+core*.4+accent+.25*fine+inner,.0,.97);
    opacity*=smoothstep(.0,.15,v)*(1.-smoothstep(.966,1.,v));
    gl_FragColor=vec4(c*intensity*.84,alpha*opacity*envelope*ornament*bladeFade);
`+output+`}`

class LayerView {
  readonly root=new T.Group()
  private uniforms={
    pigment:{value:new T.Color()},trim:{value:new T.Color()},ripple:{value:new T.Color()},
    intensity:{value:1},alpha:{value:1},clock:{value:0},
    waves:{value:V()},amplitudes:{value:V()},ornament:{value:1},trail:{value:1},
    open:{value:1},blossom:{value:1},bladeFade:{value:1},fan:{value:0},petals:{value:8},hardness:{value:0},
    direction:{value:1},lead:{value:1},
  }
  private make(geometry:T.BufferGeometry,fragmentShader:string,order:number){
    const material=new T.ShaderMaterial({
      vertexShader:vertex,fragmentShader,uniforms:this.uniforms,side:T.DoubleSide,
      depthWrite:false,transparent:true,forceSinglePass:true,
    })
    const mesh=new T.Mesh(geometry,material)
    mesh.renderOrder=order
    mesh.frustumCulled=false
    this.root.add(mesh)
    return mesh
  }
  private floor=this.make(new T.PlaneGeometry(2,2).rotateX(-Math.PI*.5),seal,1)
  private blade=this.make(new T.PlaneGeometry(1,1,72,5),crescent,2)
  private dst={solid:new Batch('body','surface'),ribbons:new Batch('trail','ribbon'),sparks:new Batch('impact','spark')}
  constructor(scene:T.Scene){
    scene.add(this.root)
    this.root.name='SkillStudio/Patterns'
    for(const pass of Object.values(this.dst))this.root.add(pass.mesh)
    const positions=this.blade.geometry.getAttribute('position') as T.BufferAttribute
    positions.setUsage(T.DynamicDrawUsage)
  }
  sample({skill:s,time,center,yaw,hand,direction}:Layer) {
    this.root.visible=false
    const field=s.pattern==='field'
    const age=time-s.release
    const radius=s.area
    const last=Math.max(0,(s.count-1)*s.interval)
    const life=field?Math.max(.9,s.duration+.3):1
    if(!(field||s.pattern==='sweep')||radius<.001||age<(s.charge?-.18:0)||age>=last+life)return
    const dir=direction?Math.sign(direction):s.hand==='left'?-1:1
    const local=hand?V(hand.x-center.x,hand.y-center.y,hand.z-center.z).applyAxisAngle(V(0,1),-yaw):null
    const height=T.MathUtils.lerp(T.MathUtils.clamp(local?.y??.84,.29,1.87),.87,smooth((age-.19)/.43))
    const open=s.charge?smooth((age+.18)/.18):1
    const release=smooth((age+.057)/.13)
    const fade=1-smooth((age-last-life*.59)/(life*.41))
    const alpha=open*fade*(.54+.46*release)
    if(alpha<.001)return
    const count=s.shape==='custom'&&s.form?T.MathUtils.clamp(s.form.count*2,4,16):
      s.shape==='crystal'?6:s.shape==='wing'?8:s.shape==='ring'?10:5
    const hard=s.shape==='crystal'||s.form?.blade==='spike'||s.form?.blade==='plate'
    const front=clamp((age+.175)/.33)
    const lead=.5-.5*Math.cos(Math.PI*front)
    const pulseIndex=s.interval>.0001?Math.min(s.count-1,Math.floor(Math.max(0,age)/s.interval+1e-6)):0
    const dt=age-pulseIndex*s.interval
    const u=this.uniforms
    const bladeFade=field?1:1-smooth((age-.4)/.6)
    this.root.visible=true
    this.root.position.set(center.x,center.y,center.z)
    this.root.rotation.y=yaw
    this.floor.position.y=.024
    this.floor.scale.set(radius,1,radius)
    this.floor.visible=s.body||s.impact||(s.charge&&age<0)
    this.blade.visible=!field&&s.body&&bladeFade>.001
    u.pigment.value.set(s.color)
    if(age<0&&s.look?.charge)u.pigment.value.lerp(new T.Color(s.look.charge),smooth(-age/.09))
    u.trim.value.set(s.accent)
    u.ripple.value.set(s.look?.impact??s.color)
    u.intensity.value=.77+.37*s.glow
    u.alpha.value=alpha
    u.clock.value=time
    let pulse=0
    for(let i=0;i<3;i++){
      const phase=clamp((dt+i*s.interval)/.51)
      const amp=s.impact&&i<=pulseIndex?Math.sin(Math.PI*phase):0
      u.waves.value.setComponent(i,.12+.96*(1-(1-phase)**2))
      u.amplitudes.value.setComponent(i,amp)
      pulse=Math.max(pulse,amp)
    }
    u.ornament.value=s.body?1:age<0?.65:pulse
    u.trail.value=s.tail?1:0
    u.open.value=open
    u.blossom.value=.23+.77*smooth((age+.14)/.46)
    u.bladeFade.value=bladeFade
    u.fan.value=field?0:1
    u.petals.value=count
    u.hardness.value=hard?1:0
    u.direction.value=dir
    u.lead.value=lead
    for(const pass of Object.values(this.dst))pass.reset()
    if(this.blade.visible)this.drawArc(radius,height,dir,lead,time,age,fade,alpha*bladeFade,s,local)
    const style=s.look?.burst
    const drift=style==='spiral'?1.45:.43
    // The leading wave and echoes are analytic in local time. Capping accents
    // avoids turning a closely spaced volley into a stack of white overlays.
    if(s.impact)for(let echo=0;echo<=Math.min(2,pulseIndex);echo++){
      const v=clamp((dt+echo*s.interval)/.62)
      const peak=Math.sin(v*Math.PI)
      if(peak<.001)continue
      const r=radius*(.21+.763*(1-(1-v)**2))
      band(this.dst.ribbons,field?104:56,.16+.34*echo,fade*peak*.69/(echo+1),(t,c,w)=>{
        const a=field?t*TAU:(t*2-1)*halfArc
        const y=.039+(.053+.04*Math.sin(a*count+v*4))*peak
        c.copy(polar(a,r,y))
        w.copy(polar(a,radius*.021,y*.34))
        return field?1:Math.sin(t*Math.PI)**.5
      })
    }
    if(s.body&&bladeFade>.001){
      const copies=field?Math.min(count,8):1
      for(let i=0;i<copies;i++){
        const a=field?TAU*i/copies+age*.31*dir:dir*halfArc*(2*lead-1)
        const baseSize=Math.min(radius*(field?.101:.147),.09+s.size*.29)
        const scale=baseSize*alpha*bladeFade*(field?.62+.38*release:1)*(.91+.09*Math.sin(i+time*5))
        const y=field?.026+scale*1.08+release*(.064+.051*Math.sin(i*2.21+time*3)):height+.08
        const pos=polar(a,radius*(field?.827:.898),y)
        if(scale>.005)body(this.dst,s.shape,pos,polar(a+dir*Math.PI*.5,1,.13),scale,time,i*1.9,s.form,true)
        this.dst.sparks.emit(pos,scale*1.64,.14,alpha*.66,Ink.Halo)
      }
    }
    if(s.tail||s.impact||age<0&&s.charge){
      const particles=Math.ceil((field?65:45)*s.density)
      for(let i=0;i<particles;i++){
        const phase=(noise(i+4)+time*(.27+.44*noise(i+5)))%1
        const amp=Math.sin(phase*Math.PI)**2
        const a=field?noise(i)*TAU+phase*drift*dir:dir*halfArc*(2*lead*noise(i)-1)
        const r=radius*(.48+.488*noise(i+32))*(.75+.25*open)
        const y=(field?.037:height*.91)+phase*(.14+.57*noise(i+23))
        const p=polar(a,r,y)
        const size=Math.min(.125,radius*(.008+.032*noise(i+16)))
        this.dst.sparks.emit(p,size,noise(i+31),amp*alpha,i%3===0?Ink.Star:Ink.Dust)
      }
    }
    this.dst.solid.commit(s,time)
    this.dst.ribbons.commit(s,time,s.look?.trail??s.color)
    this.dst.sparks.commit(s,time,s.look?.impact??s.color)
  }
  private drawArc(r:number,height:number,dir:number,lead:number,time:number,age:number,fade:number,alpha:number,s:Skill,local:T.Vector3|null){
    const geo=this.blade.geometry,points=geo.getAttribute('position'),uv=geo.getAttribute('uv')
    const end=Math.max(.055,lead),start=Math.min(.87,end*.015+.84*smooth((age-.14)/.85))
    const curve=(t:number,v:number)=>{
      const a=dir*halfArc*(2*(start+(end-start)*t)-1)
      const cross=Math.sin(Math.PI*t)**.72
      const outer=r*(.96+.025*Math.sin(Math.PI*t))
      const distance=outer-r*(1-v)*cross*(.36+.09*s.power)
      const elevation=height+.13*Math.sin(t*Math.PI)-.16*(1-t)
        +.11*cross*(v-.5)+.048*cross*Math.cos(v*5.1+t*4.1-time*4.1)
      return polar(a,distance,Math.max(.055,elevation))
    }
    for(let i=0;i<points.count;i++){
      const p=curve(uv.getX(i),uv.getY(i))
      points.setXYZ(i,p.x,p.y,p.z)
    }
    points.needsUpdate=true
    if(s.tail){
      // At release the streak leaves the actual hand or prop tip. Once the arm
      // recovers, let the arc finish independently instead of pulling it back.
      const grip=1-smooth((age-.12)/.29)
      if(local&&grip>.001){
        for(let i=0;i<2;i++){
          const target=curve(.8-i*.13,.24)
          const control=polar(dir*halfArc*(2*lead-1.23-i*.2),r*.52,height+.22-i*.26)
          band(this.dst.ribbons,28,i?.85:.18,alpha*grip*.6,(t,c,w)=>{
            c.copy(local).multiplyScalar((1-t)**2).addScaledVector(control,2*t*(1-t)).addScaledVector(target,t*t)
            const swell=Math.sin(t*Math.PI)**.6
            w.set(.019*dir,.036,.028).multiplyScalar(.32+swell)
            return .23+.77*swell
          })
        }
      }
      for(let i=0;i<4;i++){
        band(this.dst.ribbons,48,i%2?.83:.14,alpha*.59,(t,c,w)=>{
          const life=Math.sin(t*Math.PI)**.66
          c.copy(curve(t,.26+.21*i))
          c.y+=life*(.082*Math.sin(time*4.4+3*i+6*t)+.026*i)
          w.set(0,(.014+.01*fade)*life,0)
          return life
        })
      }
    }
    this.dst.sparks.emit(curve(1,.87),Math.min(.29,r*.11),.68,alpha*fade)
  }
  dispose(){
    for(const pass of Object.values(this.dst))pass.dispose()
    for(const mesh of [this.floor,this.blade]){mesh.geometry.dispose();mesh.material.dispose()}
    this.root.removeFromParent()
  }
}

/** One reusable draw set per concurrently active skill. No accumulated simulation. */
export class Patterns {
  private views:LayerView[]=[]
  constructor(private scene:T.Scene){}
  update(layers:Layer[]){
    let n=0
    for(const layer of layers){
      if(layer.skill.pattern!=='sweep'&&layer.skill.pattern!=='field')continue
      const visual=this.views[n]??=new LayerView(this.scene)
      visual.sample(layer)
      n++
    }
    for(;n<this.views.length;n++)this.views[n].root.visible=false
  }
  dispose(){
    for(const view of this.views)view.dispose()
    this.views=[]
  }
}
