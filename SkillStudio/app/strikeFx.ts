import * as T from 'three'
import type {Skill,Point,Contact} from '../sdk/model.js'
import {Batch,Ink} from '../vfx/material.js'
import {V,TAU,band,clamp,from,noise,smooth,up} from '../vfx/forms.js'
import {inkStrike} from './inkStrike.js'

/** 释放局部秒数、世界米、绕 Y 弧度。读取 expression 与现有 impact 开关，
 * 不改范围与接触事件。CPU 回归用 tests/inkStrike.test.ts 和 tests/vfx-strike.test.ts。 */
export type StrikeLayer={skill:Skill;time:number;center:Point;yaw:number;contacts:Contact[]}
type Kind='basic'|'heavy'|'rising'|'empowered'|'sweep'
type Style={tilt:number;span:number;depth:number;lead:number;decay:number;weight:number;reach:number}

// tilt 为画面中光弧的倾角，span 为半角，lead/decay 为出手点前后的显示秒数。
const styles:Record<Kind,Style>={
  basic:{tilt:.23,span:1.18,depth:.41,lead:.115,decay:.19,weight:.79,reach:1.55},
  heavy:{tilt:-1.01,span:1.19,depth:.81,lead:.195,decay:.295,weight:1.42,reach:1.63},
  rising:{tilt:1.27,span:1.47,depth:.61,lead:.125,decay:.265,weight:1.11,reach:1.56},
  empowered:{tilt:-.36,span:1.52,depth:.61,lead:.155,decay:.29,weight:1.33,reach:1.67},
  sweep:{tilt:.095,span:2.13,depth:.54,lead:.18,decay:.315,weight:1.03,reach:1.63}
}

// u 沿弧长，v 从暗侧走向外沿。连续色层、细纤维与镜面闪点均由曲面参数求值。
const luminous=/* glsl */`
  varying vec2 vUv;
  varying vec4 vInk;
  uniform vec3 tint,accent;
  uniform float time,glow;
  uniform bool inkMode;
  ${inkStrike}
  float line(float d,float w){
    float aa=max(.001,fwidth(d)*.67);
    return 1.-smoothstep(max(0.,w-aa),w+aa,abs(d));
  }
  void main(){
    if(inkMode){
      gl_FragColor=darkStroke();
    }else{
    float u=vUv.x,v=vUv.y;
    float drift=u*5.7-time*4.4;
    float curl=sin(drift+v*6.)*.027+sin(2.4*drift+v*13.)*.013;
    float p=v+curl*(1.-v);
    float threads=sin(p*47.+sin(3.*drift+p*5.)*1.5)*.5+.5;
    float glint=.5+.5*cos(2.4*drift-p*4.1);
    float strand=pow(threads,5.)*(.28+.72*glint);
    float rim=line(p-.893,.032);
    float inner=line(p-.714,.009);
    float gold=line(p-.962,.011)+.73*line(p-.564-.11*sin(drift),.007);
    float flow=exp(-abs(p-.837)*7.);
    float sparks=pow(.5+.5*cos(22.*u-time*6.+p*3.),10.);
    vec3 base=pow(max(vec3(.001),tint),vec3(1.24));
    vec3 trim=pow(max(vec3(.001),accent),vec3(1.23));
    vec3 hue=mix(base,trim,vInk.y);
    vec3 gleam=mix(hue,vec3(1.),.44);
    vec3 c=hue*(.067+.34*strand+.45*p*p+flow*(.66+.35*glow));
    c+=gleam*(rim*(1.25+.82*glow)+.52*inner+flow*sparks*.48);
    c+=trim*gold*1.89;
    c*=vInk.z;
    float edge=smoothstep(0.,.46,v)*(1.-smoothstep(.971,1.,v));
    float a=edge*(.32+.29*strand+.31*flow+.35*rim+.41*gold+.26*inner)*vInk.w;
    gl_FragColor=vec4(c,clamp(a,0.,1.));
    }
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`

/** 从出手时刻双向求光带，前沿在零时刻恰好经过人物正前方。
 * 位置全部按米在世界空间生成，向左手切换时镜像，切换机位不会带动物件。
 */
class Stroke {
  readonly root=new T.Group()
  private sheet=new Batch('body','ribbon')
  private threads=new Batch('trail','ribbon')
  private dust=new Batch('trail','spark')
  private flashes=new Batch('impact','spark')
  private lines=new Batch('impact','ribbon')
  private readonly passes=[this.sheet,this.threads,this.dust,this.lines,this.flashes]
  private readonly x=V()
  private readonly z=V()
  constructor(parent:T.Object3D){
    this.sheet.mesh.material.fragmentShader=luminous
    this.lines.mesh.renderOrder=4
    this.root.name='StrikeFx'
    parent.add(this.root)
    for(const pass of this.passes)this.root.add(pass.mesh)
  }
  sample({skill:s,time:t,center,yaw,contacts}:StrikeLayer){
    for(const pass of this.passes)pass.reset()
    const {kind,chain}=s.melee!
    const style=styles[kind]
    const {amplitude=1,weight=1}=s.expression??{}
    const side=s.hand==='left'?-1:1
    const tilt=kind==='basic'?(s.power>.9?-.31:.22):style.tilt
    this.x.set(Math.cos(yaw),0,-Math.sin(yaw))
    this.z.set(Math.sin(yaw),0,Math.cos(yaw))
    const age=t-s.release
    const lead=Math.min(style.lead,s.release)
    // chain 是接招时刻。允许衔接后只剩窄短余辉，避免上一层覆盖下一次起势。
    const decay=Math.min(style.decay,Math.max(.115,chain-s.release+.055))
    if(age>=-lead&&age<decay&&(s.body||s.tail)){
      const rise=clamp((age+lead)/Math.max(.001,lead))
      const u=clamp(age/decay)
      const power=smooth(rise/.79)*(1-smooth((u-.16)/.84))
      const front=age<0?rise**2.5-1:1-(1-clamp(u*1.51))**2.4
      const back=-1+1.99*smooth((u-.13)/.87)
      const mid=from(center).addScaledVector(up,.99)
      if(power>.001&&front>back){
        // Only vary angular travel and the separation of the brush layers.
        // At release, front=0 always lands at the same world-space mark.
        const brush={...style,span:Math.min(2.78,style.span*(.71+.44*amplitude)),
          depth:style.depth*(.87+.36*amplitude)}
        this.arc(s,mid,t,brush,side,tilt,front,back,power,0)
        const crossed=kind==='empowered'
        const echoTilt=crossed?-tilt+.18:tilt+(.09+.14*amplitude)*(tilt>0?-1:1)
        const echoPower=crossed?.82:kind==='heavy'?.68:.51*smooth((amplitude-.62)/.85)
        if(echoPower>.01)this.arc(s,mid,t,brush,side,echoTilt,front-.14,back+.13,power*echoPower,1)
      }
    }
    if(s.impact){
      const seen=new Set<number>()
      for(let i=contacts.length-1;i>=0;i--){
        const hit=contacts[i],elapsed=t-hit.time
        if(hit.target<0||elapsed<0||elapsed>.52||seen.has(hit.target))continue
        seen.add(hit.target)
        this.burst(s,kind,hit,elapsed,center.y,style.weight*(.49+.61*weight),side,tilt)
      }
    }
    this.sheet.commit(s,t,s.color,center.y)
    for(const pass of [this.threads,this.dust])pass.commit(s,t,s.look?.trail,center.y)
    for(const pass of [this.lines,this.flashes])pass.commit(s,t,s.look?.impact,center.y)
    this.root.visible=this.passes.some(p=>p.mesh.visible)
  }
  private arc(s:Skill,center:T.Vector3,t:number,style:Style,side:number,tilt:number,front:number,back:number,
    power:number,echo:number){
    if(front<=back)return
    const span=style.span
    const axis=this.x.clone().multiplyScalar(side*Math.cos(tilt)).addScaledVector(up,Math.sin(tilt))
    const normal=this.x.clone().multiplyScalar(-side*Math.sin(tilt)).addScaledVector(up,Math.cos(tilt))
    const width=style.depth*(echo?.43:1)*T.MathUtils.clamp(.78+s.size*.55,.82,1.31)
    const reach=T.MathUtils.clamp(.28*style.reach+.72*s.area,.35,8)-(echo?.17:0)
    const set=(p:T.Vector3,u:number,v:number,lift=0)=>{
      const a=span*T.MathUtils.lerp(back,front,u)
      const taper=Math.max(0,Math.sin(Math.PI*u))**.57
      const r=reach-(1-v)*Math.min(width,reach*.8)*taper-.035*(1-u)
      p.copy(center).addScaledVector(axis,r*Math.sin(a))
        .addScaledVector(this.z,r*Math.cos(a))
        .addScaledVector(normal,lift+.082*Math.sin(v*Math.PI)*taper+.035*Math.sin(a*3))
      const floorBand=center.y-.54
      if(p.y<floorBand)p.y=floorBand-.42*Math.tanh((floorBand-p.y)/.42)
      return taper
    }
    const steps=56,depth=6,point=V()
    if(s.body){
      for(let i=0;i<=steps;i++)for(let j=0;j<=depth;j++){
        const u=i/steps,v=j/depth
        const tip=set(point,u,v)
        const k=this.sheet.vertex(point,u,v,Ink.Ribbon,echo?.85:.035,echo?1.18:1,power*tip**.43)
        if(i&&j){
          const base=k-depth-2
          this.sheet.tri(base,base+1,k)
          this.sheet.tri(base,k,k-1)
        }
      }
    }
    if(!s.tail||s.trail<=0)return
    const density=s.density
    const ink=s.expression?.shade==='ink'
    const tailPower=power*smooth(s.trail/.15)
    const amount=tailPower*(ink?.62:1)
    const threadCount=echo?3:Math.ceil(4+density*3)
    for(let i=0;i<threadCount;i++){
      const end=.81+noise(i+28)*.19,start=noise(i+12)*.31
      const shift=(i%2?1:-1)*(.036+.084*noise(i))
      const hue=i%3?.17:.81
      band(this.threads,34,hue,amount*.89,(q,c,w)=>{
        const u=T.MathUtils.lerp(start,end,q)
        const k=Math.sin(q*Math.PI)**.77
        const v=i<3?.93+noise(i+8)*.18:.21+.5*noise(i+7)
        set(c,u,v+.078*Math.sin(t*9+q*7+i),shift*k)
        w.copy(normal).multiplyScalar((i<2?.028:.013)*k)
          .addScaledVector(this.z,(i%2?.013:-.013)*k)
        return k
      })
    }
    // Slivers peel off the back of the stroke along its local tangent.
    // Submit them in the alpha-blended ribbon batch, never the glow sprites.
    if(!echo){
      const tangent=V(),radial=V()
      const n=Math.ceil((ink?11:5)*density)
      for(let i=0;i<n;i++){
        const u=.09+.78*noise(i+61),a=span*T.MathUtils.lerp(back,front,u)
        const lift=(i%2?1:-1)*(.064+.22*noise(i+77))*(1-u)
        const pressure=set(point,u,1.11+.38*noise(i+83),lift)
        tangent.copy(axis).multiplyScalar(Math.cos(a)).addScaledVector(this.z,-Math.sin(a))
        radial.copy(axis).multiplyScalar(Math.sin(a)).addScaledVector(this.z,Math.cos(a))
        const length=(.072+.42*noise(i+137))*pressure*Math.min(1,reach)*(front-back)*.64
        const thick=(.027+.049*noise(i+54))*(ink?1:.56)
        band(this.threads,5,.34,tailPower*pressure,(q,c,w)=>{
          const fold=Math.max(0,Math.sin(q*Math.PI))*(1.52-q)
          c.copy(point).addScaledVector(tangent,(q-.74)*length)
            .addScaledVector(normal,lift*(1-q))
          w.copy(radial).multiplyScalar(.62).addScaledVector(normal,(i%2?1:-1)*(.51+.63*q))
            .multiplyScalar(thick*fold)
          c.y=Math.max(center.y-.97+Math.abs(w.y),c.y)
          return 1
        })
      }
    }
    for(let i=0;i<Math.ceil(density*(echo?8:26)*(ink?.28:1));i++){
      const u=noise(i+21)
      const offset=.26*(1-u)*(noise(i+7)-.5)
      set(point,u,.44+noise(i)*.66,offset)
      this.dust.emit(point,.032+.073*noise(i+39),noise(i+31),amount*Math.sin(u*Math.PI),i%4?Ink.Dust:Ink.Star)
    }
  }
  private burst(s:Skill,kind:Kind,hit:Contact,age:number,floor:number,weight:number,side:number,tilt:number){
    const u=clamp(age/(hit.immune?.13:.175+.146*weight)),fade=1-smooth(u)
    if(fade<.002)return
    const p=from(hit.pos),seed=hit.target*77+hit.shot*123
    const scale=(.34+.68*weight)*(hit.secondary?.61:1)*(hit.immune?.32:1)
    const flash=1-smooth(age/(.067+.026*weight))
    const radiant=kind==='empowered'
    const hot=hit.immune?.12:.72
    const dark=s.expression?.shade==='ink'
    if(!dark)this.flashes.emit(p,scale*.53,hot,flash*.61,Ink.Halo)
    this.flashes.emit(p,scale*(dark?.18:radiant?.55:.41),hot,flash,Ink.Star)
    // 接触点固定在 SDK 事件的世界坐标。角色后退和后续连段不拖动已经发生的闪光。
    const count=Math.ceil((hit.secondary?5:12)*Math.sqrt(s.density*weight))
    for(let i=0;i<count;i++){
      const id=seed+i
      const a=tilt+(i===0?0:i===1?Math.PI:i%3?(noise(id)-.5)*1.76:noise(id)*TAU)
      const outward=this.x.clone().multiplyScalar(side*Math.cos(a))
        .addScaledVector(up,Math.sin(a)+(kind==='rising'?.32:.09))
        .addScaledVector(this.z,i===0?.12:(noise(id+5)-.21)*1.36).normalize()
      // Roll each streak independently around the strike direction. A fan
      // with coplanar widths disappears in a side-on full-body view.
      const normal=V().crossVectors(outward,this.z).normalize()
      const binormal=V().crossVectors(outward,normal)
      const roll=i===0?.79:i===1?-.84:noise(id+71)*TAU
      normal.multiplyScalar(Math.cos(roll)).addScaledVector(binormal,Math.sin(roll))
      const length=scale*(i===0?1.18:i===1?.77:.28+.68*noise(id+55))
      const phase=clamp(u*(.87+.45*noise(id+6)))
      const k=(1-smooth(phase))*fade
      if(k<.005)continue
      const offset=1-(1-phase)**2
      const tip=V()
      const width=(i===0?.108:i===1?.073:.024+.035*noise(id+3))*(dark?1.43:1)
      band(this.lines,7,i%4?hot:.12,k,(v,c,w)=>{
        const reach=offset+(.71-.42*phase)*v
        c.copy(p).addScaledVector(outward,length*reach).addScaledVector(up,-.91*phase*phase)
          .addScaledVector(normal,scale*(noise(id+11)-.5)*.13*v*(1-v))
        const edge=Math.max(0,Math.sin(v*Math.PI))**.72*(1.36-v)
        w.copy(normal).multiplyScalar(edge*width*scale*k)
        c.y=Math.max(floor+.018+Math.abs(w.y),c.y)
        tip.copy(c)
        return smooth(v*9)
      })
      if(!dark||i%4===0)this.flashes.emit(tip,(.046+.062*noise(id+8))*scale,hot,k,i%4?Ink.Dust:Ink.Star)
    }
  }
  dispose(){
    for(const pass of this.passes)pass.dispose()
    this.root.removeFromParent()
  }
}

/** 每个同时活动的节点复用一套几何，无历史积分，允许任意时刻跳转。 */
export class StrikeFx {
  private pool:Stroke[]=[]
  constructor(private parent:T.Object3D){}
  update(layers:readonly StrikeLayer[]){
    let n=0
    for(const layer of layers){
      if(!layer.skill.melee||layer.time<0)continue
      const stroke=this.pool[n]??=new Stroke(this.parent)
      stroke.sample(layer)
      n++
    }
    for(;n<this.pool.length;n++)this.pool[n].root.visible=false
  }
  dispose(){
    for(const stroke of this.pool)stroke.dispose()
    this.pool=[]
  }
}
